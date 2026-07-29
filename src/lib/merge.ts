import { isBlankDegree, dateSortKey } from "./dates";
import { namesLikelyMatch } from "./identity";
import type {
  EducationEntry,
  ExperienceEntry,
  FieldAlternate,
  FieldSource,
  GitHubProfile,
  LinkedInProfile,
  MergedProfile,
  ParsedResume,
  PortfolioProfile,
  ProjectEntry,
  ResumeLinks,
  SourcedEducation,
  SourcedExperience,
  SourcedField,
  SourcedProject,
  SourcedSkill,
} from "./types";

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Word tokens for Jaccard similarity (avoids Meta ⊂ Metamorph). */
export function wordTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

/** Token Jaccard; true when identical or overlap ratio ≥ threshold. */
export function similar(a: string, b: string, threshold = 0.66): boolean {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  const ta = wordTokens(a);
  const tb = wordTokens(b);
  if (!ta.length || !tb.length) return false;

  // Exact multi-word phrase match with word boundaries (not substring)
  if (ta.length === 1 && tb.length === 1) {
    return ta[0] === tb[0];
  }

  const setA = new Set(ta);
  const setB = new Set(tb);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) return false;
  return intersection / union >= threshold;
}

const COUNTRY_ALIASES: Record<string, string> = {
  india: "india",
  in: "india",
  bharat: "india",
  usa: "united states",
  us: "united states",
  "u.s.": "united states",
  "u.s.a.": "united states",
  "united states": "united states",
  "united states of america": "united states",
  america: "united states",
  uk: "united kingdom",
  "u.k.": "united kingdom",
  "united kingdom": "united kingdom",
  britain: "united kingdom",
  england: "united kingdom",
  scotland: "united kingdom",
  wales: "united kingdom",
  uae: "united arab emirates",
  "united arab emirates": "united arab emirates",
  germany: "germany",
  deutschland: "germany",
  france: "france",
  canada: "canada",
  australia: "australia",
  singapore: "singapore",
  japan: "japan",
  china: "china",
  brazil: "brazil",
  mexico: "mexico",
  spain: "spain",
  italy: "italy",
  netherlands: "netherlands",
  holland: "netherlands",
  sweden: "sweden",
  switzerland: "switzerland",
  ireland: "ireland",
  poland: "poland",
  portugal: "portugal",
  russia: "russia",
  korea: "south korea",
  indonesia: "indonesia",
  pakistan: "pakistan",
  bangladesh: "bangladesh",
  nepal: "nepal",
};

const COUNTRY_TOKENS = new Set(Object.values(COUNTRY_ALIASES));

function locationTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .map((t) => COUNTRY_ALIASES[t] || t)
    .filter((t) => t.length > 1);
}

function specificityScore(location: string): number {
  const toks = locationTokens(location);
  // Prefer city+region over country-only
  const nonCountry = toks.filter((t) => !COUNTRY_TOKENS.has(t));
  return nonCountry.length * 10 + toks.length + Math.min(location.length, 40) / 40;
}

/**
 * True when locations refer to the same place at different granularity
 * (e.g. "Pune, India" vs "India", or "Austin, TX" vs "Texas, USA").
 */
export function locationCompatible(a: string, b: string): boolean {
  if (!a?.trim() || !b?.trim()) return false;
  if (similar(a, b, 0.45)) return true;

  const ta = locationTokens(a);
  const tb = locationTokens(b);
  if (!ta.length || !tb.length) return false;

  const setA = new Set(ta);
  const setB = new Set(tb);

  // One is a subset of the other (country-only contained in city,country)
  if (ta.every((t) => setB.has(t)) || tb.every((t) => setA.has(t))) return true;

  const countriesA = ta.filter((t) => COUNTRY_TOKENS.has(t));
  const countriesB = tb.filter((t) => COUNTRY_TOKENS.has(t));
  const placeA = ta.filter((t) => !COUNTRY_TOKENS.has(t));
  const placeB = tb.filter((t) => !COUNTRY_TOKENS.has(t));
  const shareCountry = countriesA.some((c) => countriesB.includes(c));

  // Explicit different countries → incompatible
  if (countriesA.length && countriesB.length && !shareCountry) return false;

  // Share a city/state token
  if (placeA.some((t) => placeB.includes(t))) return true;

  // Country-only (typical GitHub "India") vs city / city+country → compatible, not a conflict
  const onlyCountryA = placeA.length === 0 && countriesA.length > 0;
  const onlyCountryB = placeB.length === 0 && countriesB.length > 0;
  if (onlyCountryA || onlyCountryB) return true;

  return false;
}

type ScalarKind = "name" | "prose" | "location" | "exact";

function mergeScalar(
  kind: ScalarKind,
  candidatesIn: { source: FieldSource; value: string }[],
  preferSource?: FieldSource
): SourcedField | undefined {
  const candidates = candidatesIn.filter((c) => c.value.trim());
  if (!candidates.length) return undefined;

  let primary = candidates[0];

  if (kind === "location") {
    // Prefer the most specific place string (city > country-only like GitHub "India")
    primary = [...candidates].sort((a, b) => specificityScore(b.value) - specificityScore(a.value))[0];
    // LinkedIn still preferred when equally specific
    if (preferSource) {
      const preferred = candidates.find((c) => c.source === preferSource);
      if (
        preferred &&
        specificityScore(preferred.value) >= specificityScore(primary.value) - 0.5
      ) {
        primary = preferred;
      }
    }
  } else if (preferSource) {
    const preferred = candidates.find((c) => c.source === preferSource);
    if (preferred) primary = preferred;
  }

  if (kind === "name" && !preferSource) {
    const longest = [...candidates].sort((a, b) => b.value.length - a.value.length)[0];
    if (
      candidates.every(
        (c) => namesLikelyMatch(c.value, longest.value) || similar(c.value, longest.value)
      )
    ) {
      primary = longest;
    }
  }

  const sources: FieldSource[] = [primary.source];
  const variants: FieldAlternate[] = [];
  const conflicts: FieldAlternate[] = [];

  for (const c of candidates) {
    if (c.source === primary.source && c.value === primary.value) continue;

    if (kind === "name") {
      if (namesLikelyMatch(c.value, primary.value) || similar(c.value, primary.value)) {
        if (!sources.includes(c.source)) sources.push(c.source);
        continue;
      }
      conflicts.push({ source: c.source, value: c.value });
      if (!sources.includes(c.source)) sources.push(c.source);
      continue;
    }

    if (kind === "prose") {
      if (similar(c.value, primary.value, 0.5)) {
        if (!sources.includes(c.source)) sources.push(c.source);
        continue;
      }
      variants.push({ source: c.source, value: c.value });
      if (!sources.includes(c.source)) sources.push(c.source);
      continue;
    }

    if (kind === "location") {
      if (locationCompatible(c.value, primary.value) || similar(c.value, primary.value, 0.4)) {
        if (!sources.includes(c.source)) sources.push(c.source);
        // Coarser wording (e.g. GitHub "India") is a variant, not a conflict
        if (norm(c.value) !== norm(primary.value)) {
          variants.push({ source: c.source, value: c.value });
        }
        continue;
      }
      conflicts.push({ source: c.source, value: c.value });
      if (!sources.includes(c.source)) sources.push(c.source);
      continue;
    }

    if (similar(c.value, primary.value)) {
      if (!sources.includes(c.source)) sources.push(c.source);
    } else {
      conflicts.push({ source: c.source, value: c.value });
      if (!sources.includes(c.source)) sources.push(c.source);
    }
  }

  return {
    value: primary.value,
    source: primary.source,
    sources,
    variants: variants.length ? variants : undefined,
    conflicts: conflicts.length ? conflicts : undefined,
  };
}

const SKILL_ALIASES: Record<string, string> = {
  js: "JavaScript",
  javascript: "JavaScript",
  ts: "TypeScript",
  typescript: "TypeScript",
  "node.js": "Node.js",
  nodejs: "Node.js",
  node: "Node.js",
  "react.js": "React",
  reactjs: "React",
  "next.js": "Next.js",
  nextjs: "Next.js",
  "vue.js": "Vue",
  postgresql: "PostgreSQL",
  postgres: "PostgreSQL",
  mongodb: "MongoDB",
  "c++": "C++",
  cpp: "C++",
  "c#": "C#",
  csharp: "C#",
  "machine learning": "Machine Learning",
  ml: "Machine Learning",
  "deep learning": "Deep Learning",
  ai: "AI",
  llm: "LLM",
  "ci/cd": "CI/CD",
};

function canonicalizeSkill(skill: string): string {
  const trimmed = skill.trim();
  if (!trimmed) return "";
  const key = trimmed.toLowerCase();
  return SKILL_ALIASES[key] || trimmed;
}

/** Only promote GitHub languages that contribute a meaningful share of bytes. */
function significantGitHubLanguages(github: GitHubProfile): string[] {
  const entries = Object.entries(github.languages);
  if (!entries.length) return [];
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (total <= 0) return [];
  return entries
    .filter(([, bytes]) => bytes / total >= 0.08)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([lang]) => lang);
}

function mergeSkills(
  resume: string[],
  linkedin?: LinkedInProfile | null,
  github?: GitHubProfile | null,
  portfolio?: PortfolioProfile | null
): SourcedSkill[] {
  const map = new Map<string, Set<FieldSource>>();

  const add = (skill: string, source: FieldSource) => {
    const canonical = canonicalizeSkill(skill);
    if (!canonical) return;
    const existing = [...map.entries()].find(
      ([k]) => similar(k, canonical) || norm(k) === norm(canonical)
    );
    if (existing) {
      existing[1].add(source);
      return;
    }
    map.set(canonical, new Set([source]));
  };

  for (const s of resume) add(s, "resume");
  for (const s of linkedin?.skills || []) add(s, "linkedin");
  for (const s of portfolio?.skills || []) add(s, "portfolio");
  if (github) {
    for (const lang of significantGitHubLanguages(github)) add(lang, "github");
    const topicSkip = new Set([
      "hacktoberfest",
      "good-first-issue",
      "help-wanted",
      "github",
      "git",
    ]);
    for (const repo of github.topRepos.slice(0, 8)) {
      for (const t of repo.topics || []) {
        const clean = t.trim().toLowerCase().replace(/-/g, " ");
        if (clean.length < 2 || clean.length > 32 || topicSkip.has(clean)) continue;
        if (/^\d+$/.test(clean)) continue;
        add(t.replace(/-/g, " "), "github");
      }
    }
  }

  return [...map.entries()]
    .map(([skill, sources]) => ({ skill, sources: [...sources] }))
    .sort((a, b) => a.skill.localeCompare(b.skill));
}

function educationMatches(a: EducationEntry, b: EducationEntry): boolean {
  if (!similar(a.institution, b.institution, 0.6)) return false;
  const degA = isBlankDegree(a.degree) ? "" : a.degree;
  const degB = isBlankDegree(b.degree) ? "" : b.degree;
  if (degA && degB && similar(degA, degB, 0.5)) return true;
  if (a.field && b.field && similar(a.field, b.field, 0.5)) return true;
  // Same school + both blank degrees → treat as same row to enrich
  if (!degA && !degB && !a.field && !b.field) return true;
  // Same school, one blank degree — allow enrich if fields align or missing
  if ((!degA || !degB) && (!a.field || !b.field || similar(a.field || "", b.field || "", 0.5))) {
    return true;
  }
  return false;
}

function mergeEducation(
  resume: EducationEntry[],
  linkedin?: LinkedInProfile | null,
  portfolio?: PortfolioProfile | null
): SourcedEducation[] {
  const out: SourcedEducation[] = resume.map((e) => ({ ...e, source: "resume" as const }));

  const addFrom = (list: EducationEntry[], source: FieldSource) => {
    for (const e of list) {
      if (!e.institution?.trim()) continue;
      const match = out.find((r) => educationMatches(r, e));
      if (match) {
        if (isBlankDegree(match.degree) && e.degree && !isBlankDegree(e.degree)) {
          match.degree = e.degree;
        }
        if (!match.field && e.field) match.field = e.field;
        if (!match.startDate && e.startDate) match.startDate = e.startDate;
        if (!match.endDate && e.endDate) match.endDate = e.endDate;
        if (!match.details && e.details) match.details = e.details;
        if (!match.gpa && e.gpa) match.gpa = e.gpa;
        if (!match.activities && e.activities) match.activities = e.activities;
        continue;
      }
      out.push({
        ...e,
        degree: isBlankDegree(e.degree) ? "" : e.degree,
        source,
      });
    }
  };

  addFrom(linkedin?.education || [], "linkedin");
  addFrom(portfolio?.education || [], "portfolio");

  return out
    .filter((e) => e.institution?.trim())
    .sort((a, b) => dateSortKey(b.startDate, b.endDate) - dateSortKey(a.startDate, a.endDate));
}

function experienceMatches(a: ExperienceEntry, b: ExperienceEntry): boolean {
  return similar(a.company, b.company, 0.66) && similar(a.title, b.title, 0.66);
}

function mergeExperience(
  resume: ExperienceEntry[],
  linkedin?: LinkedInProfile | null,
  portfolio?: PortfolioProfile | null,
  allowPortfolio = false
): SourcedExperience[] {
  const out: SourcedExperience[] = resume.map((e) => ({ ...e, source: "resume" as const }));

  const addFrom = (list: ExperienceEntry[], source: FieldSource) => {
    for (const e of list) {
      if (!e.company?.trim() || !e.title?.trim()) continue;
      const match = out.find((r) => experienceMatches(r, e));
      if (match) {
        if (!match.description && e.description) match.description = e.description;
        if (!match.location && e.location) match.location = e.location;
        if (!match.startDate && e.startDate) match.startDate = e.startDate;
        if (!match.endDate && e.endDate) match.endDate = e.endDate;
        if ((!match.highlights || !match.highlights.length) && e.highlights?.length) {
          match.highlights = e.highlights;
        }
      } else {
        out.push({ ...e, source });
      }
    }
  };

  addFrom(linkedin?.experience || [], "linkedin");
  if (allowPortfolio) addFrom(portfolio?.experience || [], "portfolio");
  return out.sort(
    (a, b) => dateSortKey(b.startDate, b.endDate) - dateSortKey(a.startDate, a.endDate)
  );
}

function mergeProjects(
  resume: ProjectEntry[],
  github?: GitHubProfile | null,
  portfolio?: PortfolioProfile | null
): SourcedProject[] {
  const out: SourcedProject[] = resume.map((p) => ({ ...p, source: "resume" as const }));

  const addProject = (p: ProjectEntry, source: FieldSource, extra?: Partial<SourcedProject>) => {
    const match = out.find(
      (x) =>
        similar(x.name, p.name, 0.66) || (x.url && p.url && norm(x.url) === norm(p.url))
    );
    if (match) {
      if (!match.description && p.description) match.description = p.description;
      if (!match.url && p.url) match.url = p.url;
      if ((!match.technologies || !match.technologies.length) && p.technologies?.length) {
        match.technologies = p.technologies;
      }
      return;
    }
    out.push({ ...p, source, ...extra });
  };

  for (const p of portfolio?.projects || []) addProject(p, "portfolio");

  if (github) {
    for (const repo of github.topRepos) {
      // Include named repos with any signal of substance (or recent activity)
      const hasSignal =
        !!repo.description ||
        repo.stars > 0 ||
        (repo.topics && repo.topics.length > 0) ||
        !!repo.readmeExcerpt ||
        !!repo.pushedAt;
      if (!hasSignal) continue;
      addProject(
        {
          name: repo.name,
          description: repo.description,
          technologies: [
            ...(repo.language ? [repo.language] : []),
            ...(repo.topics || []),
          ],
          url: repo.url,
        },
        "github",
        {
          stars: repo.stars,
          forks: repo.forks,
          language: repo.language,
          readmeExcerpt: repo.readmeExcerpt,
          topics: repo.topics,
          pushedAt: repo.pushedAt,
        }
      );
    }
  }

  return out;
}

function trustedLinkedIn(linkedin?: LinkedInProfile | null): LinkedInProfile | null | undefined {
  if (!linkedin) return linkedin;
  return linkedin.verified ? linkedin : null;
}

function trustedGitHub(github?: GitHubProfile | null): GitHubProfile | null | undefined {
  if (!github) return github;
  return github.verified ? github : null;
}

export function mergeProfiles(
  resume: ParsedResume,
  links: ResumeLinks,
  linkedin?: LinkedInProfile | null,
  github?: GitHubProfile | null,
  portfolio?: PortfolioProfile | null
): MergedProfile {
  const li = trustedLinkedIn(linkedin);
  const gh = trustedGitHub(github);
  const allowPortfolio = Boolean(links.portfolio?.trim());
  const pf = allowPortfolio ? portfolio : null;

  const pick = (
    kind: ScalarKind,
    resumeVal?: string,
    liVal?: string,
    ghVal?: string,
    pfVal?: string,
    prefer?: FieldSource
  ) => {
    const c: { source: FieldSource; value: string }[] = [];
    if (resumeVal?.trim()) c.push({ source: "resume", value: resumeVal.trim() });
    if (liVal?.trim()) c.push({ source: "linkedin", value: liVal.trim() });
    if (ghVal?.trim()) c.push({ source: "github", value: ghVal.trim() });
    if (pfVal?.trim()) c.push({ source: "portfolio", value: pfVal.trim() });
    return mergeScalar(kind, c, prefer);
  };

  return {
    name: pick("name", resume.name, li?.name, gh?.name || gh?.login),
    email: pick("exact", resume.email),
    phone: pick("exact", resume.phone),
    location: pick(
      "location",
      resume.location,
      li?.location,
      gh?.location,
      undefined,
      // Prefer LinkedIn when present; specificity sort still beats country-only GitHub
      li?.location ? "linkedin" : resume.location ? "resume" : undefined
    ),
    headline: pick(
      "prose",
      resume.headline,
      li?.headline,
      undefined,
      pf?.title,
      li?.headline ? "linkedin" : undefined
    ),
    summary: pick(
      "prose",
      resume.summary,
      li?.about,
      gh?.bio,
      pf?.about,
      li?.about ? "linkedin" : undefined
    ),
    skills: mergeSkills(resume.skills || [], li, gh, pf),
    education: mergeEducation(resume.education || [], li, pf),
    experience: mergeExperience(resume.experience || [], li, pf, allowPortfolio),
    projects: mergeProjects(resume.projects || [], gh, pf),
    links: {
      linkedin: links.linkedin || linkedin?.url,
      github: links.github || github?.url,
      portfolio: links.portfolio || portfolio?.url || (gh?.blog || undefined),
      other: [
        ...new Set([
          ...(links.other || []),
          ...(pf?.links || []).filter(
            (u) =>
              u &&
              u !== links.linkedin &&
              u !== links.github &&
              u !== links.portfolio &&
              !/linkedin\.com|github\.com/i.test(u)
          ),
        ]),
      ].slice(0, 20),
    },
    linkedin: linkedin || undefined,
    github: github || undefined,
    portfolio: portfolio || undefined,
  };
}

export function buildEnrichResponse(
  resume: ParsedResume,
  links: ResumeLinks,
  linkedin: LinkedInProfile | null | undefined,
  github: GitHubProfile | null | undefined,
  errors?: { linkedin?: string; github?: string; portfolio?: string },
  previous?: {
    linkedin?: LinkedInProfile | null;
    github?: GitHubProfile | null;
    portfolio?: PortfolioProfile | null;
  },
  portfolio?: PortfolioProfile | null | undefined
) {
  const li = linkedin !== undefined ? linkedin : previous?.linkedin ?? null;
  const gh = github !== undefined ? github : previous?.github ?? null;
  const pf = portfolio !== undefined ? portfolio : previous?.portfolio ?? null;

  return {
    linkedin: li,
    github: gh,
    portfolio: pf,
    merged: mergeProfiles(resume, links, li, gh, pf),
    errors: errors && Object.keys(errors).length ? errors : undefined,
  };
}
