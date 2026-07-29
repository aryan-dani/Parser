import type { ParsedResume, ProjectEntry } from "./types";

export type UrlKind =
  | "linkedin"
  | "github"
  | "google_form"
  | "form"
  | "demo"
  | "portfolio"
  | "social"
  | "other";

const FORM_HOSTS = [
  "docs.google.com/forms",
  "forms.gle",
  "forms.office.com",
  "typeform.com",
  "jotform.com",
  "airtable.com/shr",
];

const DEMO_HOSTS = [
  "vercel.app",
  "netlify.app",
  "herokuapp.com",
  "onrender.com",
  "fly.dev",
  "pages.dev",
];

const SOCIAL_HOSTS = ["twitter.com", "x.com", "instagram.com", "youtube.com", "medium.com"];

export function classifyUrl(raw: string): UrlKind {
  const url = raw.trim().toLowerCase();
  if (!url) return "other";
  if (url.includes("linkedin.com")) return "linkedin";
  if (url.includes("github.com")) return "github";
  if (FORM_HOSTS.some((h) => url.includes(h))) return "google_form";
  if (url.includes("/form") && url.includes("google")) return "google_form";
  if (DEMO_HOSTS.some((h) => url.includes(h))) return "demo";
  if (SOCIAL_HOSTS.some((h) => url.includes(h))) return "social";
  if (url.startsWith("http://") || url.startsWith("https://")) return "portfolio";
  return "other";
}

function normTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2);
}

function projectMatchScore(project: ProjectEntry, url: string): number {
  const urlLower = url.toLowerCase();
  const nameTokens = normTokens(project.name);
  let score = 0;
  for (const t of nameTokens) {
    if (urlLower.includes(t)) score += 2;
  }
  const descTokens = normTokens(project.description || "");
  for (const t of descTokens.slice(0, 5)) {
    if (urlLower.includes(t)) score += 1;
  }
  return score;
}

function bestProjectForUrl(projects: ProjectEntry[], url: string): ProjectEntry | null {
  if (!projects.length) return null;
  let best: ProjectEntry | null = null;
  let bestScore = 0;
  for (const p of projects) {
    if (p.url?.trim()) continue;
    const score = projectMatchScore(p, url);
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return bestScore >= 2 ? best : projects.find((p) => !p.url) || null;
}

/** Attach form/demo URLs to projects; keep forms out of links.other. */
export function reconcileProjectLinks(resume: ParsedResume): ParsedResume {
  const projects = resume.projects.map((p) => ({ ...p }));
  const other: string[] = [];
  const portfolio = resume.links.portfolio;

  const ingest = (raw?: string) => {
    const url = raw?.trim();
    if (!url) return;
    const kind = classifyUrl(url);
    if (kind === "linkedin" || kind === "github") return;

    if (kind === "google_form" || kind === "form" || kind === "demo") {
      const target = bestProjectForUrl(projects, url);
      if (target && !target.url) {
        target.url = url;
        return;
      }
      const withoutUrl = projects.filter((p) => !p.url?.trim());
      if (withoutUrl.length === 1) {
        withoutUrl[0].url = url;
        return;
      }
      return;
    }

    if (!other.includes(url)) other.push(url);
  };

  for (const u of resume.links.other ?? []) ingest(u);
  if (portfolio && classifyUrl(portfolio) === "google_form") ingest(portfolio);

  return {
    ...resume,
    projects,
    links: {
      ...resume.links,
      portfolio:
        portfolio && classifyUrl(portfolio) !== "google_form" ? portfolio : resume.links.portfolio,
      other,
    },
  };
}

export function postProcessResume(resume: ParsedResume): ParsedResume {
  return reconcileProjectLinks(resume);
}
