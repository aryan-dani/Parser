import type {
  GitHubActivityItem,
  GitHubActivitySummary,
  GitHubOrg,
  GitHubProfile,
  GitHubRepo,
  ParsedResume,
} from "./types";
import { validateGitHubIdentity } from "./identity";

interface GhUser {
  login: string;
  name: string | null;
  bio: string | null;
  location: string | null;
  blog: string | null;
  company: string | null;
  avatar_url: string | null;
  twitter_username: string | null;
  created_at: string | null;
  hireable: boolean | null;
  public_repos: number;
  followers: number;
  following: number;
  html_url: string;
}

interface GhRepo {
  name: string;
  full_name: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  html_url: string;
  topics?: string[];
  fork: boolean;
  pushed_at?: string | null;
  updated_at?: string | null;
}

interface GhOrg {
  login: string;
  description: string | null;
  html_url?: string;
  url: string;
}

interface GhEvent {
  type: string;
  created_at: string;
  repo?: { name: string };
}

interface GhReadme {
  content?: string;
  encoding?: string;
}

function headers(): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "resume-parser",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const token = process.env.GITHUB_TOKEN;
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

export function parseGitHubUsername(urlOrUser: string): string | null {
  const trimmed = urlOrUser.trim();
  if (!trimmed) return null;

  if (!trimmed.includes("/") && !trimmed.includes(".")) {
    return trimmed.replace(/^@/, "");
  }

  try {
    const u = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
    if (!u.hostname.includes("github.com")) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (!parts.length) return null;
    const skip = new Set(["features", "topics", "collections", "events", "sponsors", "settings"]);
    if (skip.has(parts[0].toLowerCase())) return null;
    return parts[0];
  } catch {
    return null;
  }
}

function ghErrorMessage(status: number, body: string): string {
  if (status === 404) return "GitHub user not found (404). Check the username/URL.";
  if (status === 403 && /rate limit/i.test(body)) {
    return "GitHub API rate limit hit. Add a free GITHUB_TOKEN to .env.local and retry.";
  }
  if (status === 401) return "GitHub token rejected. Check GITHUB_TOKEN in .env.local.";
  return `GitHub API ${status}: ${body.slice(0, 200)}`;
}

async function ghFetch<T>(path: string): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, { headers: headers() });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(ghErrorMessage(response.status, body));
  }
  return response.json() as Promise<T>;
}

async function ghFetchOptional<T>(path: string): Promise<T | null> {
  const response = await fetch(`https://api.github.com${path}`, { headers: headers() });
  if (response.status === 404) return null;
  if (!response.ok) {
    const body = await response.text();
    throw new Error(ghErrorMessage(response.status, body));
  }
  return response.json() as Promise<T>;
}

function decodeReadme(readme: GhReadme | null): string | undefined {
  if (!readme?.content) return undefined;
  try {
    const raw =
      readme.encoding === "base64"
        ? Buffer.from(readme.content.replace(/\n/g, ""), "base64").toString("utf8")
        : readme.content;
    return raw.slice(0, 1500).trim();
  } catch {
    return undefined;
  }
}

function summarizeEvents(events: GhEvent[]): GitHubActivitySummary {
  let pushes = 0;
  let pullRequests = 0;
  let issues = 0;
  let other = 0;
  const recent: GitHubActivityItem[] = [];

  for (const e of events) {
    if (e.type === "PushEvent") pushes += 1;
    else if (e.type === "PullRequestEvent") pullRequests += 1;
    else if (e.type === "IssuesEvent" || e.type === "IssueCommentEvent") issues += 1;
    else other += 1;

    if (recent.length < 12) {
      recent.push({
        type: e.type.replace(/Event$/, ""),
        repo: e.repo?.name,
        createdAt: e.created_at,
      });
    }
  }

  return { pushes, pullRequests, issues, other, recent };
}

export async function fetchGitHubProfile(
  urlOrUser: string,
  resume?: Pick<ParsedResume, "name">
): Promise<GitHubProfile> {
  const login = parseGitHubUsername(urlOrUser);
  if (!login) {
    throw new Error("Could not parse GitHub username from URL");
  }

  const [user, repos, orgsRaw, eventsRaw] = await Promise.all([
    ghFetch<GhUser>(`/users/${login}`),
    ghFetch<GhRepo[]>(`/users/${login}/repos?per_page=100&sort=updated`),
    ghFetchOptional<GhOrg[]>(`/users/${login}/orgs?per_page=20`).catch(() => null),
    ghFetchOptional<GhEvent[]>(`/users/${login}/events/public?per_page=30`).catch(() => null),
  ]);

  const ownRepos = repos.filter((r) => !r.fork);
  const ranked = [...ownRepos].sort((a, b) => {
    const score = (r: GhRepo) => {
      const pushed = r.pushed_at ? new Date(r.pushed_at).getTime() : 0;
      const recency = pushed ? Math.min(1, pushed / Date.now()) : 0;
      return r.stargazers_count * 10 + r.forks_count * 3 + (r.description ? 2 : 0) + recency;
    };
    return score(b) - score(a) || (b.pushed_at || "").localeCompare(a.pushed_at || "");
  });
  const topSlice = ranked.slice(0, 10);
  const deepSlice = topSlice.slice(0, 6);

  const deepDetails = await Promise.all(
    deepSlice.map(async (r) => {
      const [langs, readme] = await Promise.all([
        ghFetchOptional<Record<string, number>>(`/repos/${r.full_name}/languages`).catch(
          () => null
        ),
        ghFetchOptional<GhReadme>(`/repos/${r.full_name}/readme`).catch(() => null),
      ]);
      return { full_name: r.full_name, langs, readme: decodeReadme(readme) };
    })
  );

  const deepMap = new Map(deepDetails.map((d) => [d.full_name, d]));

  const languages: Record<string, number> = {};
  let usedByteWeights = false;
  for (const d of deepDetails) {
    if (d.langs && Object.keys(d.langs).length) {
      usedByteWeights = true;
      for (const [lang, bytes] of Object.entries(d.langs)) {
        languages[lang] = (languages[lang] || 0) + bytes;
      }
    }
  }
  if (!usedByteWeights) {
    for (const r of ownRepos) {
      if (r.language) languages[r.language] = (languages[r.language] || 0) + 1;
    }
  }

  const topRepos: GitHubRepo[] = topSlice.map((r) => {
    const deep = deepMap.get(r.full_name);
    return {
      name: r.name,
      description: r.description || undefined,
      language: r.language || undefined,
      stars: r.stargazers_count,
      forks: r.forks_count,
      url: r.html_url,
      topics: r.topics,
      readmeExcerpt: deep?.readme,
      languageBytes: deep?.langs || undefined,
      pushedAt: r.pushed_at || undefined,
    };
  });

  const orgs: GitHubOrg[] = (orgsRaw || []).map((o) => ({
    login: o.login,
    description: o.description || undefined,
    url: o.html_url || `https://github.com/${o.login}`,
  }));

  const identity = validateGitHubIdentity(
    { login: user.login, name: user.name || undefined },
    { name: resume?.name }
  );

  return {
    url: user.html_url,
    login: user.login,
    name: user.name || undefined,
    bio: user.bio || undefined,
    location: user.location || undefined,
    blog: user.blog || undefined,
    company: user.company || undefined,
    avatarUrl: user.avatar_url || undefined,
    twitterUsername: user.twitter_username || undefined,
    createdAt: user.created_at || undefined,
    hireable: user.hireable ?? undefined,
    publicRepos: user.public_repos,
    followers: user.followers,
    following: user.following,
    topRepos,
    languages,
    orgs,
    activity: eventsRaw ? summarizeEvents(eventsRaw) : undefined,
    source: "github",
    verified: identity.verified,
    matchConfidence: identity.confidence,
    verifyReason: identity.reason,
  };
}
