import { isBlankDegree } from "../dates";
import { classifyUrl, postProcessResume } from "../link-classify";
import {
  linkedInParsedSchema,
  normalizeLinks,
  parsedResumeSchema,
  portfolioParsedSchema,
} from "../schema";
import type {
  EducationEntry,
  ExperienceEntry,
  ParsedResume,
  ProjectEntry,
  ResumeLinks,
} from "../types";
import type { DocumentCorpus } from "../document/types";
import { getOllamaModelName, ollamaChatJson } from "./ollama";
import {
  headerRepairFormatSchema,
  linkedInFormatSchema,
  portfolioFormatSchema,
  resumeFormatSchema,
} from "./schema";

const EXTRACT_PROMPT = `You are an expert resume parser. Extract structured candidate data from the resume text below with maximum accuracy.

Rules:
- Fill EVERY field in the schema. Use an empty string "" only when the document truly lacks that value. Use [] for empty lists.
- The candidate name is usually the largest / first prominent line at the top of the resume — never leave name empty if a person name is present. If the name is written with the surname first (e.g., "PATIL TEJAS SUBHASH"), normalize and reorder it to "First Name [Middle Name] Last Name" format (e.g., "Tejas Subhash Patil") so that the first name is always the first word in the name string.
- Prefer exact values from the document; do not invent employers, degrees, or dates.
- Normalize LinkedIn URLs to https://www.linkedin.com/in/... when possible.
- Normalize GitHub URLs to https://github.com/<username> when possible.
- Bare domains like github.com/user or www.example.com are still URLs — put them in the correct links fields with https://.
- Put any other URLs in links.other (or links.portfolio for personal sites).
- Google Forms, Typeform, or project demo URLs belong on the matching project as project.url — NOT in links.other or links.portfolio.
- skills should be a clean deduplicated list of technical and soft skills mentioned.
- certifications: list professional certs (AWS, PMP, etc.) with name, optional issuer and date.
- languages: spoken/written languages when listed.
- experience.technologies: tools/frameworks used in each role when mentioned.
- experience.isCurrent: true when end date is Present/current or role is ongoing.
- notes: briefly mention low-confidence fields or OCR ambiguities if any.
- Use the HINTS section when present to fill name/email/phone/urls if the body missed them.

Return JSON matching the schema exactly.`;

const HEADER_REPAIR_PROMPT = `Extract ONLY the candidate name, headline/title line, and profile links from this resume header text.

Rules:
- name: the person's full name (usually the first large line). If the name is written with the surname first (e.g., "PATIL TEJAS SUBHASH"), normalize and reorder it to "First Name [Middle Name] Last Name" format (e.g., "Tejas Subhash Patil") so that the first name is always the first word in the name string.
- headline: role/title line if present (e.g. "AI Engineering Student & Full Stack Developer"), else "".
- links.linkedin / links.github / links.portfolio: normalize with https:// when possible.
- links.other: any remaining profile URLs.
- Do not invent. Use "" for missing strings and [] for other.

Return JSON matching the schema exactly.`;

const LINKEDIN_PROMPT = `You are extracting a COMPLETE structured LinkedIn profile from scraped page text.

Extract EVERY experience role and education entry you can find. LinkedIn pages often list:
- Multiple roles at the same company (include each role separately)
- Internships, leadership positions, part-time and full-time roles
- University degrees with field of study, dates, GPA, activities
- High school / secondary education

Rules:
- Fill EVERY field. Use "" only when truly absent; use [] for empty lists.
- Only use facts for the SPECIFIC person described below.
- If text is about a different person, return empty arrays.
- Do NOT invent jobs or schools.
- Do NOT output "N/A", "null", or "Unknown" for degree — use empty string and put school name in institution.
- Dates: prefer human forms like "Jan 2025", "Present", "2022" — never ISO timestamps.
- experience: one object per role (company + title required). Include location and description/highlights when present.
- education: institution required; degree should be the actual degree name (B.Tech, High School, etc.) when stated.
- skills: include skills mentioned under roles or skills section.
- Be thorough — missing experience/education is worse than slightly imperfect formatting.

Return JSON matching the schema exactly.`;

const PORTFOLIO_PROMPT = `Extract structured professional data from this personal portfolio / website content.

Rules:
- Fill EVERY field. Use "" only when truly absent; use [] for empty lists.
- Pull about/bio, skills, projects (name, description, tech, url), work experience, and education when present.
- Prefer facts on the page; do not invent.
- Projects should include demo or repo links when present.
- Return JSON matching the schema.`;

/** Turn "" into undefined; drop empty nested objects (preserve arrays). */
export function stripEmptyDeep(value: unknown): unknown {
  if (value === "") return undefined;
  if (Array.isArray(value)) {
    return value.map(stripEmptyDeep);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const stripped = stripEmptyDeep(v);
      if (stripped === undefined) continue;
      if (
        stripped &&
        typeof stripped === "object" &&
        !Array.isArray(stripped) &&
        Object.keys(stripped as object).length === 0
      ) {
        continue;
      }
      out[k] = stripped;
    }
    return out;
  }
  return value;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/**
 * After stripEmptyDeep, drop incomplete list rows so Zod doesn't fail on
 * `{ name: undefined }` / `{ company: undefined }` from lazy LLM array items.
 */
export function normalizeStructuredPayload(raw: unknown): unknown {
  const stripped = stripEmptyDeep(raw);
  if (!isRecord(stripped)) return stripped;
  const obj: Record<string, unknown> = { ...stripped };

  if (Array.isArray(obj.projects)) {
    obj.projects = obj.projects.filter(
      (p) => isRecord(p) && typeof p.name === "string" && p.name.trim().length > 0
    );
  }
  if (Array.isArray(obj.experience)) {
    obj.experience = obj.experience.filter(
      (e) =>
        isRecord(e) &&
        typeof e.company === "string" &&
        e.company.trim().length > 0 &&
        typeof e.title === "string" &&
        e.title.trim().length > 0
    );
  }
  if (Array.isArray(obj.education)) {
    obj.education = obj.education
      .filter(
        (e) => isRecord(e) && typeof e.institution === "string" && e.institution.trim().length > 0
      )
      .map((e) => {
        const ed = e as Record<string, unknown>;
        return {
          ...ed,
          degree: typeof ed.degree === "string" ? ed.degree : "",
        };
      });
  }
  if (Array.isArray(obj.skills)) {
    obj.skills = obj.skills.filter((s) => typeof s === "string" && s.trim().length > 0);
  }
  if (Array.isArray(obj.links)) {
    // portfolioParsedSchema uses string[]; resume uses object — only filter string arrays
    if (obj.links.every((l) => l == null || typeof l === "string")) {
      obj.links = obj.links.filter((l) => typeof l === "string" && l.trim().length > 0);
    }
  }

  return obj;
}

function sanitizeEducation(list: EducationEntry[]): EducationEntry[] {
  return list
    .filter((e) => e.institution?.trim())
    .map((e) => ({
      ...e,
      degree: isBlankDegree(e.degree) ? "" : e.degree.trim(),
      startDate: e.startDate?.includes("T") ? e.startDate.slice(0, 7) : e.startDate,
      endDate: e.endDate?.includes("T") ? e.endDate.slice(0, 7) : e.endDate,
    }));
}

function sanitizeExperience(list: ExperienceEntry[]): ExperienceEntry[] {
  return list
    .filter((e) => e.company?.trim() && e.title?.trim())
    .map((e) => {
      let startDate = e.startDate?.includes("T") ? e.startDate.slice(0, 7) : e.startDate;
      let endDate = e.endDate?.includes("T") ? e.endDate.slice(0, 7) : e.endDate;
      const isCurrent =
        e.isCurrent ?? (!endDate?.trim() || /present|current|now/i.test(endDate));

      const yearRe = /(?:19|20)\d{2}/;
      const startY = startDate ? Number(yearRe.exec(startDate)?.[0]) : null;
      const endY = endDate && !isCurrent ? Number(yearRe.exec(endDate)?.[0]) : null;
      if (startY != null && endY != null && endY < startY) {
        endDate = isCurrent ? endDate : "";
      }

      return {
        ...e,
        startDate,
        endDate,
        isCurrent,
      };
    });
}

export function applyHints(resume: ParsedResume, corpus: DocumentCorpus): ParsedResume {
  const next: ParsedResume = {
    ...resume,
    links: {
      ...resume.links,
      other: [...(resume.links.other || [])],
    },
  };

  if (!next.name?.trim() && corpus.hints.probableName) {
    next.name = corpus.hints.probableName;
  }
  if (!next.email && corpus.hints.emails[0]) next.email = corpus.hints.emails[0];
  if (!next.phone && corpus.hints.phones[0]) next.phone = corpus.hints.phones[0];

  for (const url of corpus.hints.urls) {
    const kind = classifyUrl(url);
    if (kind === "linkedin" && !next.links.linkedin) {
      next.links.linkedin = url;
      continue;
    }
    if (kind === "github" && !next.links.github) {
      next.links.github = url;
      continue;
    }
    if (kind === "portfolio" && !next.links.portfolio) {
      next.links.portfolio = url;
      continue;
    }
    if (kind === "google_form" || kind === "form" || kind === "demo") continue;

    if (
      !next.links.other.includes(url) &&
      url !== next.links.linkedin &&
      url !== next.links.github &&
      url !== next.links.portfolio
    ) {
      // Personal sites that classified as other/social → prefer as portfolio once
      if (
        !next.links.portfolio &&
        /^https?:\/\/(www\.)?(?!linkedin\.|github\.)/i.test(url)
      ) {
        const host = url.replace(/^https?:\/\//i, "").split("/")[0];
        if (host && !host.includes("forms.") && host.includes(".")) {
          next.links.portfolio = url;
          continue;
        }
      }
      if (kind === "other" || kind === "social") {
        next.links.other.push(url);
      }
    }
  }

  return next;
}

function needsHeaderRepair(resume: ParsedResume): boolean {
  const noName = !resume.name?.trim();
  const noLinks =
    !resume.links.linkedin &&
    !resume.links.github &&
    !resume.links.portfolio &&
    !(resume.links.other || []).length;
  return noName || noLinks;
}

/** Regex hints already cover identity — skip a second LLM repair pass. */
function hintsSufficientForHeader(corpus: DocumentCorpus): boolean {
  const hasName = Boolean(corpus.hints.probableName?.trim());
  const hasContact =
    corpus.hints.urls.length > 0 || corpus.hints.emails.length > 0;
  return hasName && hasContact;
}

async function repairHeader(
  corpus: DocumentCorpus,
  resume: ParsedResume
): Promise<ParsedResume> {
  const header = corpus.text.slice(0, 1200);
  const hintsBlock = [
    corpus.hints.probableName ? `Probable name: ${corpus.hints.probableName}` : "",
    corpus.hints.urls.length ? `URLs: ${corpus.hints.urls.slice(0, 15).join(", ")}` : "",
    corpus.hints.emails.length ? `Emails: ${corpus.hints.emails.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const raw = await ollamaChatJson<unknown>({
      prompt: `${HEADER_REPAIR_PROMPT}\n\n${hintsBlock ? `HINTS:\n${hintsBlock}\n\n` : ""}---\n${header}\n---`,
      schema: headerRepairFormatSchema,
      temperature: 0.05,
    });
  const stripped = stripEmptyDeep(raw) as {
      name?: string;
      headline?: string;
      links?: ResumeLinks;
    };

    const next = { ...resume, links: { ...resume.links, other: [...(resume.links.other || [])] } };
    if (!next.name?.trim() && stripped.name?.trim()) next.name = stripped.name.trim();
    if (!next.headline?.trim() && stripped.headline?.trim()) next.headline = stripped.headline.trim();
    if (stripped.links) {
      const repaired = normalizeLinks({
        linkedin: next.links.linkedin || stripped.links.linkedin,
        github: next.links.github || stripped.links.github,
        portfolio: next.links.portfolio || stripped.links.portfolio,
        other: [...(next.links.other || []), ...(stripped.links.other || [])],
      });
      next.links = repaired;
    }
    return next;
  } catch (err) {
    console.warn("Header repair pass failed:", err);
    return resume;
  }
}

export async function parseResumeFromCorpus(
  corpus: DocumentCorpus
): Promise<{ resume: ParsedResume; model: string }> {
  const hintsBlock = [
    corpus.hints.probableName ? `Probable name: ${corpus.hints.probableName}` : "",
    corpus.hints.emails.length ? `Emails found: ${corpus.hints.emails.join(", ")}` : "",
    corpus.hints.phones.length ? `Phones found: ${corpus.hints.phones.join(", ")}` : "",
    corpus.hints.urls.length ? `URLs found: ${corpus.hints.urls.slice(0, 20).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const prompt = [
    EXTRACT_PROMPT,
    hintsBlock ? `\nHINTS (regex pre-scan):\n${hintsBlock}` : "",
    `\nExtraction method: ${corpus.method} (${corpus.charCount} chars)`,
    "\n--- RESUME TEXT ---\n",
    corpus.text.slice(0, 48000),
    "\n--- END ---",
  ].join("");

  const raw = await ollamaChatJson<unknown>({
    prompt,
    schema: resumeFormatSchema,
    temperature: 0.1,
  });

  const stripped = normalizeStructuredPayload(raw);
  const parsed = parsedResumeSchema.parse(stripped);
  const links = normalizeLinks(parsed.links ?? { other: [] });

  let resume: ParsedResume = postProcessResume({
    ...parsed,
    skills: parsed.skills ?? [],
    education: sanitizeEducation(parsed.education ?? []),
    experience: sanitizeExperience(parsed.experience ?? []),
    projects: parsed.projects ?? [],
    certifications: parsed.certifications ?? [],
    languages: parsed.languages ?? [],
    awards: parsed.awards ?? [],
    achievements: parsed.achievements ?? [],
    links,
  });

  resume = applyHints(resume, corpus);
  resume.links = normalizeLinks(resume.links);
  resume = postProcessResume(resume);

  // Skip second LLM pass when regex hints already supplied name + contact URLs/emails
  if (needsHeaderRepair(resume) && !hintsSufficientForHeader(corpus)) {
    resume = await repairHeader(corpus, resume);
    resume = applyHints(resume, corpus);
    resume.links = normalizeLinks(resume.links);
    resume = postProcessResume(resume);
  }

  if ((corpus.method === "ocr" || corpus.ocrEngine === "vlm" || corpus.ocrEngine === "tesseract") && !resume.notes) {
    resume.notes = `Parsed via ${corpus.ocrEngine === "vlm" ? "vision model OCR" : corpus.method === "ocr" ? "OCR" : corpus.method} — verify spelling of names and dates.`;
  }

  return { resume, model: getOllamaModelName() };
}

export async function parseLinkedInText(
  content: string,
  context?: {
    expectedName?: string;
    expectedEmail?: string;
    profileUrl?: string;
    slug?: string;
  }
): Promise<{
  name?: string;
  headline?: string;
  location?: string;
  about?: string;
  skills: string[];
  education: EducationEntry[];
  experience: ExperienceEntry[];
}> {
  const clipped = content.slice(0, 28000);
  const ctx = context
    ? [
        "Expected candidate (only extract THIS person's data):",
        context.expectedName ? `- Name: ${context.expectedName}` : "",
        context.expectedEmail ? `- Email: ${context.expectedEmail}` : "",
        context.profileUrl ? `- Profile URL: ${context.profileUrl}` : "",
        context.slug ? `- URL slug: ${context.slug}` : "",
        "Extract ALL experience roles and education entries found in the text.",
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  const raw = await ollamaChatJson<unknown>({
    prompt: `${LINKEDIN_PROMPT}\n\n${ctx}\n\n---\n${clipped}\n---`,
    schema: linkedInFormatSchema,
    temperature: 0.05,
  });

  const normalized = normalizeStructuredPayload(raw);
  const result = linkedInParsedSchema.safeParse(normalized);
  if (!result.success) {
    console.warn("LinkedIn Zod parse soft-failed, using filtered payload:", result.error.issues);
    const fallback = isRecord(normalized) ? normalized : {};
    return {
      name: typeof fallback.name === "string" ? fallback.name : undefined,
      headline: typeof fallback.headline === "string" ? fallback.headline : undefined,
      location: typeof fallback.location === "string" ? fallback.location : undefined,
      about: typeof fallback.about === "string" ? fallback.about : undefined,
      skills: Array.isArray(fallback.skills)
        ? fallback.skills.filter((s): s is string => typeof s === "string")
        : [],
      education: sanitizeEducation(
        Array.isArray(fallback.education) ? (fallback.education as EducationEntry[]) : []
      ),
      experience: sanitizeExperience(
        Array.isArray(fallback.experience) ? (fallback.experience as ExperienceEntry[]) : []
      ),
    };
  }

  const parsed = result.data;
  return {
    name: parsed.name,
    headline: parsed.headline,
    location: parsed.location,
    about: parsed.about,
    skills: parsed.skills ?? [],
    education: sanitizeEducation(parsed.education ?? []),
    experience: sanitizeExperience(parsed.experience ?? []),
  };
}

export async function parsePortfolioText(
  content: string,
  url: string
): Promise<{
  title?: string;
  about?: string;
  skills: string[];
  projects: ProjectEntry[];
  experience: ExperienceEntry[];
  education: EducationEntry[];
  links: string[];
}> {
  const clipped = content.slice(0, 28000);
  const raw = await ollamaChatJson<unknown>({
    prompt: `${PORTFOLIO_PROMPT}\n\nPortfolio URL: ${url}\n\n---\n${clipped}\n---`,
    schema: portfolioFormatSchema,
    temperature: 0.1,
  });

  const normalized = normalizeStructuredPayload(raw);
  const result = portfolioParsedSchema.safeParse(normalized);
  if (!result.success) {
    console.warn("Portfolio Zod parse soft-failed, using partial payload:", result.error.issues);
    const fallback = isRecord(normalized) ? normalized : {};
    return {
      title: typeof fallback.title === "string" ? fallback.title : undefined,
      about: typeof fallback.about === "string" ? fallback.about : undefined,
      skills: Array.isArray(fallback.skills)
        ? fallback.skills.filter((s): s is string => typeof s === "string")
        : [],
      projects: Array.isArray(fallback.projects)
        ? (fallback.projects as ProjectEntry[]).filter(
            (p) => p && typeof p.name === "string" && p.name.trim()
          )
        : [],
      experience: sanitizeExperience(
        Array.isArray(fallback.experience) ? (fallback.experience as ExperienceEntry[]) : []
      ),
      education: sanitizeEducation(
        Array.isArray(fallback.education) ? (fallback.education as EducationEntry[]) : []
      ),
      links: Array.isArray(fallback.links)
        ? fallback.links.filter((l): l is string => typeof l === "string")
        : [],
    };
  }

  const parsed = result.data;
  return {
    title: parsed.title,
    about: parsed.about,
    skills: parsed.skills ?? [],
    projects: parsed.projects ?? [],
    experience: sanitizeExperience(parsed.experience ?? []),
    education: sanitizeEducation(parsed.education ?? []),
    links: parsed.links ?? [],
  };
}

/** @deprecated alias for call-site clarity */
export const parseResume = parseResumeFromCorpus;
