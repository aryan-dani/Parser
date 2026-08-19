export type FieldSource = "resume" | "linkedin" | "github" | "portfolio";

export interface EducationEntry {
  institution: string;
  degree: string;
  field?: string;
  startDate?: string;
  endDate?: string;
  details?: string;
  gpa?: string;
  activities?: string;
}

export interface ExperienceEntry {
  company: string;
  title: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  description?: string;
  highlights?: string[];
  technologies?: string[];
  achievements?: string[];
  isCurrent?: boolean;
}

export interface CertificationEntry {
  name: string;
  issuer?: string;
  date?: string;
}

export interface ProjectEntry {
  name: string;
  description?: string;
  technologies?: string[];
  url?: string;
}

export interface ResumeLinks {
  linkedin?: string;
  github?: string;
  portfolio?: string;
  other: string[];
}

export interface ParsedResume {
  name?: string;
  email?: string;
  phone?: string;
  location?: string;
  headline?: string;
  summary?: string;
  skills: string[];
  education: EducationEntry[];
  experience: ExperienceEntry[];
  projects: ProjectEntry[];
  links: ResumeLinks;
  certifications?: CertificationEntry[];
  languages?: string[];
  awards?: string[];
  achievements?: string[];
  notes?: string;
}

export type ExtractMethod = "pdf-text" | "ocr" | "mixed";
export type OcrEngine = "vlm" | "tesseract" | "none";

export interface ParseMeta {
  filename: string;
  mimeType: string;
  model: string;
  parsedAt: string;
  /** How document text was obtained before LLM structuring */
  method?: ExtractMethod;
  charCount?: number;
  pageCount?: number;
  /** OCR engine used when method is ocr/mixed */
  ocrEngine?: OcrEngine;
  /** First ~3000 chars of extracted corpus for debugging */
  textPreview?: string;
}

export interface ParseResponse {
  resume: ParsedResume;
  links: ResumeLinks;
  parseMeta: ParseMeta;
}

export interface LinkedInProfile {
  url: string;
  name?: string;
  headline?: string;
  location?: string;
  about?: string;
  skills: string[];
  experience: ExperienceEntry[];
  education: EducationEntry[];
  experienceSnippets: string[];
  rawSnippet?: string;
  source: "tavily";
  verified: boolean;
  matchConfidence: "high" | "low" | "none";
  verifyReason?: string;
  contentChars?: number;
}

export interface PortfolioProfile {
  url: string;
  title?: string;
  about?: string;
  skills: string[];
  projects: ProjectEntry[];
  experience: ExperienceEntry[];
  education: EducationEntry[];
  links: string[];
  rawSnippet?: string;
  source: "portfolio";
}

export interface GitHubRepo {
  name: string;
  description?: string;
  language?: string;
  stars: number;
  forks: number;
  url: string;
  topics?: string[];
  readmeExcerpt?: string;
  languageBytes?: Record<string, number>;
  pushedAt?: string;
}

export interface GitHubOrg {
  login: string;
  description?: string;
  url: string;
}

export interface GitHubActivityItem {
  type: string;
  repo?: string;
  createdAt: string;
}

export interface GitHubActivitySummary {
  pushes: number;
  pullRequests: number;
  issues: number;
  other: number;
  recent: GitHubActivityItem[];
}

export interface GitHubProfile {
  url: string;
  login: string;
  name?: string;
  bio?: string;
  location?: string;
  blog?: string;
  company?: string;
  avatarUrl?: string;
  twitterUsername?: string;
  createdAt?: string;
  hireable?: boolean;
  publicRepos: number;
  followers: number;
  following: number;
  topRepos: GitHubRepo[];
  /** Weighted language bytes (or repo counts as fallback) */
  languages: Record<string, number>;
  orgs: GitHubOrg[];
  activity?: GitHubActivitySummary;
  source: "github";
  verified: boolean;
  matchConfidence?: "high" | "low" | "none";
  verifyReason?: string;
}

export interface FieldAlternate {
  source: FieldSource;
  value: string;
}

export interface SourcedField<T = string> {
  value: T;
  /** Primary source that won the merge */
  source: FieldSource;
  /** All sources that contributed or agreed */
  sources: FieldSource[];
  /**
   * Compatible alternate expressions (e.g. LinkedIn headline vs resume headline).
   * These are NOT conflicts — people write differently per platform.
   */
  variants?: FieldAlternate[];
  /** True factual contradictions only (e.g. mutually exclusive locations) */
  conflicts?: FieldAlternate[];
  /** @deprecated legacy sessions — treated as conflicts/variants in UI */
  alternates?: FieldAlternate[];
}

export interface SourcedSkill {
  skill: string;
  sources: FieldSource[];
}

export interface SourcedEducation extends EducationEntry {
  source: FieldSource;
}

export interface SourcedExperience extends ExperienceEntry {
  source: FieldSource;
}

export interface SourcedProject extends ProjectEntry {
  source: FieldSource;
  stars?: number;
  forks?: number;
  language?: string;
  readmeExcerpt?: string;
  topics?: string[];
  pushedAt?: string;
}

export interface MergedProfile {
  name?: SourcedField;
  email?: SourcedField;
  phone?: SourcedField;
  location?: SourcedField;
  headline?: SourcedField;
  summary?: SourcedField;
  skills: SourcedSkill[];
  education: SourcedEducation[];
  experience: SourcedExperience[];
  projects: SourcedProject[];
  links: ResumeLinks;
  linkedin?: LinkedInProfile;
  github?: GitHubProfile;
  portfolio?: PortfolioProfile;
}

export interface EnrichResponse {
  linkedin?: LinkedInProfile | null;
  github?: GitHubProfile | null;
  portfolio?: PortfolioProfile | null;
  merged: MergedProfile;
  errors?: {
    linkedin?: string;
    github?: string;
    portfolio?: string;
  };
}

export type EnrichSource = "linkedin" | "github" | "portfolio";

export interface JobMatch {
  job_id: string;
  title: string;
  location?: string;
  employment_type?: string;
  job_mode?: string;
  match_score: number;
  matched_must_have?: string[];
  missing_must_have?: string[];
  matched_nice_to_have?: string[];
  snippet?: string;
}

export interface SessionPayload {
  resume: ParsedResume;
  links: ResumeLinks;
  parseMeta: ParseMeta;
  enrichment?: EnrichResponse;
  /** Set after indexing into Semantic Search */
  candidateId?: string;
  indexError?: string;
  matchedJobs?: JobMatch[];
  jobsMatchError?: string;
}
