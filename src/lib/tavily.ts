import { parseLinkedInText } from "./llm/extract";
import { isBoilerplatePersonName, validateLinkedInIdentity } from "./identity";
import { experienceFromSnippets } from "./linkedin-snippets";
import type { EducationEntry, ExperienceEntry, LinkedInProfile, ParsedResume } from "./types";

interface TavilyExtractResult {
  url: string;
  raw_content?: string;
}

interface TavilyExtractResponse {
  results?: TavilyExtractResult[];
  failed_results?: { url: string; error?: string }[];
}

interface TavilySearchResult {
  title?: string;
  url?: string;
  content?: string;
  raw_content?: string;
  score?: number;
}

interface TavilySearchResponse {
  results?: TavilySearchResult[];
}

function getApiKey() {
  const key = process.env.TAVILY_API_KEY;
  if (!key) {
    throw new Error("TAVILY_API_KEY is not set. Add it to .env.local");
  }
  return key;
}

export function linkedInSlug(url: string): string | null {
  try {
    const u = new URL(url.startsWith("http") ? url : `https://${url}`);
    const parts = u.pathname.split("/").filter(Boolean);
    const inIdx = parts.findIndex((p) => p.toLowerCase() === "in");
    if (inIdx >= 0 && parts[inIdx + 1]) {
      return parts[inIdx + 1].toLowerCase().replace(/\/$/, "");
    }
    return null;
  } catch {
    return null;
  }
}

function urlMatchesSlug(resultUrl: string | undefined, slug: string): boolean {
  if (!resultUrl || !slug) return false;
  const lower = resultUrl.toLowerCase();
  return (
    lower.includes(`/in/${slug}`) ||
    lower.includes(`/in/${slug}/`) ||
    lower.endsWith(`/in/${slug}`)
  );
}

function contentMentionsSlug(content: string, slug: string): boolean {
  const lower = content.toLowerCase();
  const slugSpaced = slug.replace(/-/g, " ");
  return (
    lower.includes(`/in/${slug}`) ||
    lower.includes(slug) ||
    lower.includes(slugSpaced)
  );
}

function looksLikeLoginWall(content: string): boolean {
  const lower = content.toLowerCase();
  const loginSignals = (
    lower.match(/sign in|join now|authwall|session_redirect|agree & join/g) || []
  ).length;
  const profileSignals = (
    lower.match(/experience|education|about|skills|university|engineer|developer/g) || []
  ).length;
  return loginSignals >= 2 && profileSignals < 2 && content.length < 1500;
}

function heuristicFallback(
  content: string,
  title?: string,
  resumeName?: string
): Omit<
  LinkedInProfile,
  | "source"
  | "url"
  | "rawSnippet"
  | "experienceSnippets"
  | "verified"
  | "matchConfidence"
  | "verifyReason"
  | "contentChars"
> {
  const nameFromTitle = title
    ?.split(/[-|–—]/)[0]
    ?.replace(/linkedin/i, "")
    .trim();

  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const heading = lines.find((l) => l.startsWith("# "));
  let name = heading?.replace(/^#\s*/, "") || nameFromTitle;
  if (isBoilerplatePersonName(name)) name = undefined;
  if (!name && resumeName) name = resumeName;

  // Pull crude experience lines
  const experience: ExperienceEntry[] = [];
  for (const line of lines) {
    const m = line.match(
      /^(.+?)\s+(?:at|@|·|-)\s+(.+?)(?:\s+[–—|-]\s+|\s+\(|$)/i
    );
    if (m && m[1].length < 80 && m[2].length < 80) {
      const titlePart = m[1].replace(/^[-*•\d.]+\s*/, "").trim();
      const company = m[2].trim();
      if (
        titlePart &&
        company &&
        !/sign in|linkedin|cookie/i.test(titlePart) &&
        experience.length < 8
      ) {
        experience.push({ company, title: titlePart });
      }
    }
  }

  const education: EducationEntry[] = [];
  for (const line of lines) {
    if (/(university|college|school|institute|b\.?tech|bachelor|master|high school)/i.test(line)) {
      const cleaned = line.replace(/^[-*•#]+\s*/, "").trim();
      if (cleaned.length > 5 && cleaned.length < 160 && education.length < 6) {
        education.push({ institution: cleaned, degree: "" });
      }
    }
  }

  return {
    name,
    headline: undefined,
    location: undefined,
    about: content.slice(0, 400),
    skills: [],
    education,
    experience,
  };
}

function experienceSnippetsFrom(content: string): string[] {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 20 && l.length < 300);

  return [
    ...new Set(
      lines.filter((l) =>
        /(experience|engineer|developer|manager|intern|secretary|lead|at |company|role)/i.test(
          l
        )
      )
    ),
  ].slice(0, 12);
}

async function tavilyExtractUrls(
  urls: string[],
  query?: string
): Promise<{ content: string; failures: string[] }> {
  const response = await fetch("https://api.tavily.com/extract", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: getApiKey(),
      urls,
      extract_depth: "advanced",
      format: "markdown",
      ...(query ? { query, chunks_per_source: 5 } : {}),
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Tavily extract failed (${response.status}): ${body.slice(0, 200)}`);
  }

  const data = (await response.json()) as TavilyExtractResponse;
  const content = (data.results || [])
    .map((r) => r.raw_content?.trim() || "")
    .filter(Boolean)
    .join("\n\n---\n\n");
  const failures = (data.failed_results || []).map(
    (f) => f.error || `Failed to extract ${f.url}`
  );
  return { content, failures };
}

async function tavilySearchCollect(
  query: string,
  slug: string
): Promise<{ title?: string; content: string }> {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: getApiKey(),
      query,
      search_depth: "advanced",
      include_raw_content: true,
      max_results: 10,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Tavily search failed (${response.status}): ${body.slice(0, 200)}`);
  }

  const data = (await response.json()) as TavilySearchResponse;
  const all = data.results || [];
  // Prefer slug-matching URLs, but keep other linkedin hits as backup
  const matched = all.filter((r) => urlMatchesSlug(r.url, slug));
  const pool = matched.length ? matched : all.filter((r) => /linkedin\.com\/in\//i.test(r.url || ""));
  const chunks = pool
    .map((r) => (r.raw_content || r.content || "").trim())
    .filter((c) => c.length > 40);

  return {
    title: pool[0]?.title || matched[0]?.title,
    content: chunks.join("\n\n---\n\n"),
  };
}

/** Gather as much LinkedIn text as possible: profile + details pages + section searches. */
async function gatherLinkedInCorpus(
  url: string,
  slug: string,
  resumeName?: string
): Promise<{ content: string; title?: string }> {
  const base = `https://www.linkedin.com/in/${slug}`;
  const detailUrls = [
    url.startsWith("http") ? url : `https://${url}`,
    `${base}/`,
    `${base}/details/experience/`,
    `${base}/details/education/`,
    `${base}/details/skills/`,
    `${base}/overlay/about-this-profile/`,
  ];

  const parts: string[] = [];
  let title: string | undefined;

  // Batch extract first
  try {
    const { content } = await tavilyExtractUrls(
      detailUrls.slice(0, 4),
      "full profile experience education skills about work history jobs school degree headline"
    );
    if (content && !looksLikeLoginWall(content)) parts.push(content);
    else if (content) parts.push(content); // keep even login-ish text; search may add more
  } catch {
    // continue with per-URL + search
  }

  // Per-URL extract if batch was thin
  if (parts.join("").length < 200) {
    for (const u of detailUrls.slice(0, 3)) {
      try {
        const { content } = await tavilyExtractUrls([u]);
        if (content) parts.push(content);
      } catch {
        // next
      }
    }
  }

  const searchQueries = [
    `site:linkedin.com/in/${slug}`,
    `site:linkedin.com/in/${slug} experience education`,
    resumeName
      ? `"${resumeName}" site:linkedin.com/in/${slug}`
      : `"${slug}" site:linkedin.com/in`,
    `"linkedin.com/in/${slug}"`,
    resumeName ? `"${resumeName}" LinkedIn ${slug}` : `LinkedIn ${slug} profile`,
  ];

  for (const q of searchQueries) {
    try {
      const hit = await tavilySearchCollect(q, slug);
      if (hit.content) {
        parts.push(hit.content);
        if (!title && hit.title) title = hit.title;
      }
    } catch {
      // try next
    }
  }

  // Deduplicate while preserving order
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const p of parts) {
    const key = p.slice(0, 240);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(p);
  }

  let content = unique.join("\n\n====\n\n");

  // Soft filter: only drop if clearly wrong person AND no slug mention
  if (
    content.length > 80 &&
    resumeName &&
    !contentMentionsSlug(content, slug)
  ) {
    const first = resumeName.toLowerCase().split(/\s+/).filter((t) => t.length > 1)[0];
    if (first && !content.toLowerCase().includes(first)) {
      // Keep content anyway if it's long — user provided the URL; LLM will filter
      // Only clear if it's obviously a login wall
      if (looksLikeLoginWall(content)) content = "";
    }
  }

  return { content, title };
}

function finalizeProfile(
  url: string,
  rawSnippet: string,
  snippets: string[],
  parsed: Omit<
    LinkedInProfile,
    | "source"
    | "url"
    | "rawSnippet"
    | "experienceSnippets"
    | "verified"
    | "matchConfidence"
    | "verifyReason"
    | "contentChars"
  >,
  resume: ParsedResume,
  slug: string | null,
  contentChars: number
): LinkedInProfile {
  const cleanedName = isBoilerplatePersonName(parsed.name) ? resume.name : parsed.name;
  const identity = validateLinkedInIdentity(
    { ...parsed, name: cleanedName, rawSnippet, url },
    { name: resume.name, email: resume.email },
    slug
  );

  return {
    url,
    ...parsed,
    name: cleanedName || parsed.name,
    experienceSnippets: snippets,
    rawSnippet,
    source: "tavily",
    verified: identity.verified,
    matchConfidence: identity.confidence,
    verifyReason: identity.reason,
    contentChars,
  };
}

export async function extractLinkedIn(url: string, resume: ParsedResume): Promise<LinkedInProfile> {
  if (!url.toLowerCase().includes("linkedin.com")) {
    throw new Error("Not a LinkedIn URL");
  }

  const slug = linkedInSlug(url);
  if (!slug) {
    throw new Error("Invalid LinkedIn URL — expected format linkedin.com/in/username");
  }

  const { content, title } = await gatherLinkedInCorpus(url, slug, resume.name);

  if (!content || content.length < 80) {
    throw new Error(
      "Could not retrieve enough LinkedIn profile content (experience/education sections may be private or blocked). Try opening the profile in a browser to confirm it is public, then retry."
    );
  }

  const rawSnippet = content.slice(0, 10000);
  const snippets = experienceSnippetsFrom(content);

  const withSnippetExperience = <T extends { experience: ExperienceEntry[] }>(parsed: T): T => {
    if (parsed.experience?.length) return parsed;
    const fromSnippets = experienceFromSnippets(snippets);
    if (!fromSnippets.length) return parsed;
    return { ...parsed, experience: fromSnippets };
  };

  try {
    const structured = await parseLinkedInText(content, {
      expectedName: resume.name,
      expectedEmail: resume.email,
      profileUrl: url,
      slug,
    });

    // Prefer resume name when model/scrape returned boilerplate
    const merged = withSnippetExperience({
      ...structured,
      name: isBoilerplatePersonName(structured.name) ? resume.name : structured.name,
    });

    return finalizeProfile(
      url,
      rawSnippet,
      snippets,
      merged,
      resume,
      slug,
      content.length
    );
  } catch (err) {
    if (err instanceof Error && err.message.includes("Not a LinkedIn")) throw err;
    if (err instanceof Error && err.message.includes("Invalid LinkedIn")) throw err;
    if (err instanceof Error && err.message.includes("Could not retrieve enough")) throw err;

    console.warn("LinkedIn LLM parse failed, using heuristic fallback:", err);
    const fallback = withSnippetExperience(heuristicFallback(content, title, resume.name));
    return finalizeProfile(
      url,
      rawSnippet,
      snippets,
      fallback,
      resume,
      slug,
      content.length
    );
  }
}
