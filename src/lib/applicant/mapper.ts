import type { DocumentCorpus } from "../document/types";
import type { PdfTextItem } from "../document/pdf-coords";
import { matchContactCoords } from "../document/pdf-coords";
import type { CertificationEntry, ParsedResume, ExperienceEntry } from "../types";
import { computeProfileCompletion } from "./completion";
import { fileHashFromBuffer, resumeTextHashFromContent } from "./hashes";
import { classifyTechnicalSkills } from "./technical-skills";
import type { ApplicantDocument, ApplicantMetadata, TextCoord, WorkExperienceEntry } from "./types";

const YEAR_RE = /(?:19|20)\d{2}/;

function estimateYears(experience: WorkExperienceEntry[]): number {
  let totalMonths = 0;
  const now = new Date().getFullYear();

  for (const exp of experience) {
    const startM = YEAR_RE.exec(exp.start_date);
    if (!startM) continue;
    const startYear = Number(startM[0]);

    const endRaw = exp.end_date || "";
    const endM = YEAR_RE.exec(endRaw);
    let endYear: number;
    if (exp.isCurrent || /present|current|now/i.test(endRaw) || !endRaw.trim()) {
      endYear = now;
    } else if (endM) {
      endYear = Number(endM[0]);
    } else {
      endYear = startYear;
    }

    if (endYear < startYear && !exp.isCurrent) continue;
    const months = Math.max(0, (endYear - startYear) * 12);
    totalMonths += months > 0 ? months : 6;
  }

  return Math.max(0, Math.round(totalMonths / 12));
}

function parseYear(s?: string): number | null {
  if (!s?.trim()) return null;
  const m = YEAR_RE.exec(s);
  return m ? Number(m[0]) : null;
}

function isCurrentRole(endDate?: string): boolean {
  if (!endDate?.trim()) return true;
  return /present|current|now/i.test(endDate);
}

function sanitizeDates(startDate?: string, endDate?: string, isCurrent?: boolean): { start: string; end: string; current: boolean } {
  let start = startDate?.trim() || "";
  let end = endDate?.trim() || "";
  let current = isCurrent ?? isCurrentRole(end);

  if (current) {
    end = end || "Present";
  }

  const startY = parseYear(start);
  const endY = parseYear(end);

  if (startY != null && endY != null && endY < startY && !current) {
    end = "";
    current = true;
  }

  return { start, end, current };
}

export interface MapApplicantInput {
  resume: ParsedResume;
  corpus: DocumentCorpus;
  fileBuffer: Buffer;
  filename: string;
  mimeType: string;
  model: string;
  pdfTextItems?: PdfTextItem[];
  metadata?: ApplicantMetadata;
}

function mapWorkExperience(experience: ExperienceEntry[]) {
  return experience.map((exp) => {
    const { start, end, current } = sanitizeDates(exp.startDate, exp.endDate, exp.isCurrent);
    const responsibilities: string[] = [];
    if (exp.description?.trim()) responsibilities.push(exp.description.trim());
    for (const h of exp.highlights ?? []) {
      if (h?.trim()) responsibilities.push(h.trim());
    }

    return {
      title: exp.title?.trim() || "",
      company: exp.company?.trim() || "",
      location: exp.location?.trim() || "",
      start_date: start,
      end_date: end,
      startDate: start,
      endDate: end,
      responsibilities,
      technologiesUsed: [...(exp.technologies ?? [])].filter(Boolean),
      achievements: [...(exp.achievements ?? [])].filter(Boolean),
      isCurrent: current,
    };
  });
}

function mapCertifications(certs: CertificationEntry[] | undefined) {
  return (certs ?? []).map((c) => ({
    certificationName: c.name?.trim() || "",
    name: c.name?.trim() || "",
    issuer: c.issuer?.trim() || "",
    date: c.date?.trim() || "",
  })).filter((c) => c.certificationName);
}

function buildContact(
  resume: ParsedResume,
  coords: {
    emailCoords: TextCoord | null;
    phoneNumberCoords: TextCoord | null;
    nameCoords: TextCoord | null;
    lastNameCoords: TextCoord | null;
    linkedinCoords: TextCoord | null;
    githubCoords: TextCoord | null;
    coordinates: TextCoord[];
  }
) {
  return {
    email: resume.email?.trim() || null,
    phoneNumber: resume.phone?.trim() || null,
    linkedin: resume.links.linkedin?.trim() || null,
    github: resume.links.github?.trim() || null,
    portfolio: resume.links.portfolio?.trim() || null,
    other: resume.links.other ?? [],
    emailCoords: coords.emailCoords,
    phoneNumberCoords: coords.phoneNumberCoords,
    linkedinCoords: coords.linkedinCoords,
    githubCoords: coords.githubCoords,
    portfolioCoords: null,
    nameCoords: coords.nameCoords,
    lastNameCoords: coords.lastNameCoords,
    coordinates: coords.coordinates,
  };
}

export function mapToApplicantDocument(input: MapApplicantInput): ApplicantDocument {
  const { resume, corpus, fileBuffer, filename, metadata } = input;
  const now = new Date().toISOString();
  const resumeContent = corpus.text.trim();
  const fileHash = fileHashFromBuffer(fileBuffer);
  const resumeTextHash = resumeTextHashFromContent(resumeContent);

  const coords =
    input.pdfTextItems && input.pdfTextItems.length > 0
      ? matchContactCoords({
          items: input.pdfTextItems,
          email: resume.email,
          phone: resume.phone,
          name: resume.name,
          linkedin: resume.links.linkedin,
          github: resume.links.github,
        })
      : {
          emailCoords: null,
          phoneNumberCoords: null,
          nameCoords: null,
          lastNameCoords: null,
          linkedinCoords: null,
          githubCoords: null,
          coordinates: [] as TextCoord[],
        };

  const workExperience = mapWorkExperience(resume.experience ?? []);
  const jobTitle: string[] = [];
  for (const exp of workExperience) {
    if (exp.title && !jobTitle.includes(exp.title)) jobTitle.push(exp.title);
  }
  if (resume.headline?.trim() && !jobTitle.includes(resume.headline.trim())) {
    jobTitle.unshift(resume.headline.trim());
  }

  const location = resume.location?.trim() || "";
  const location_city = location.split(",")[0]?.trim() || "";
  const skills = [...new Set((resume.skills ?? []).map((s) => s.trim()).filter(Boolean))];
  const technicalSkills = classifyTechnicalSkills(skills);
  const years = estimateYears(workExperience);
  const currentCompany =
    workExperience.find((e) => e.isCurrent)?.company ||
    workExperience[0]?.company ||
    "";

  const education = (resume.education ?? []).map((edu) => ({
    degree: edu.degree?.trim() || "",
    fieldOfStudy: edu.field?.trim() || "",
    institute: edu.institution?.trim() || "",
    startDate: edu.startDate?.trim() || "",
    endDate: edu.endDate?.trim() || "",
    details: edu.details?.trim() || "",
    gpa: edu.gpa?.trim() || "",
  }));

  const projects = (resume.projects ?? []).map((p) => ({
    title: p.name?.trim() || "",
    name: p.name?.trim() || "",
    description: p.description?.trim() || "",
    technologies: [...(p.technologies ?? [])].filter(Boolean),
    url: p.url?.trim() || "",
  }));

  const base: ApplicantDocument = {
    name: resume.name?.trim() || "",
    summary: resume.summary?.trim() || resume.headline?.trim() || "",
    contact: buildContact(resume, coords),
    email: resume.email?.trim() || "",
    phone: resume.phone?.trim() || "",
    gender: "",
    isDifferentlyAbled: false,
    maritalStatus: "",
    workLocation: location || null,
    location_city,
    jobTitle,
    skills,
    technicalSkills,
    education,
    workExperience,
    certifications: mapCertifications(resume.certifications),
    projects,
    languages: [...(resume.languages ?? [])].filter(Boolean),
    awards: [...(resume.awards ?? [])].filter(Boolean),
    achievements: [...(resume.achievements ?? [])].filter(Boolean),
    openSourceProjects: [],
    publications: [],
    blogs: [],
    contributions: [],
    resumeContent,
    originalFileName: filename,
    fileHash,
    resumeTextHash,
    sourceType: metadata?.sourceType?.trim() || "parser",
    isEmbeddingStale: true,
    section_embeddings_status: "none",
    section_embeddings_generated_at: null,
    totalworkExperience: years,
    years_of_experience: years,
    currentCompany,
    noticePeriod: null,
    readyToRelocate: "no",
    engagementType: [],
    preferences: {
      locations: [],
      modes: [],
      skills: [],
      minMatchScore: 60,
      keywords: "",
    },
    workMode: ["onsite"],
    preferredLocations: [],
    preffered_Locations: [],
    offerInHand: false,
    offerSalary: null,
    offerJoiningDate: null,
    commsionOnCandidate: 0,
    commsisonforprohirey: 0,
    commissionForProhirey: 0,
    marginForProhirey: 0,
    totalC2HPriceWithMargin: 0,
    totalCommsionTakeFromClient: 0,
    profileCompletionStatus: { percentage: 0, status: "Pending", missingFields: [] },
    savedJobs: [],
    portfolioTemplate: null,
    appliedJobApplications: [],
    internalAppliedJobApplications: [],
    notes: [],
    roadmap: [],
    createdAt: now,
    updatedAt: now,
    parseMeta: {
      filename,
      mimeType: input.mimeType,
      model: input.model,
      parsedAt: now,
      method: corpus.method,
      charCount: corpus.charCount,
      pageCount: corpus.pageCount,
      ocrEngine: corpus.ocrEngine,
    },
  };

  base.profileCompletionStatus = computeProfileCompletion(base);

  if (metadata) {
    const passthroughKeys: (keyof ApplicantMetadata)[] = [
      "vendorId",
      "vendorDirectorId",
      "recruiterId",
      "profileOwner",
      "resumeId",
      "resume",
      "sourceType",
      "batchId",
      "candidateUserId",
      "syncedCandidateProfileId",
      "autoApplyEnabled",
      "autoApplyThreshold",
      "isProfileSyncEnabled",
      "liveImported",
      "importMethod",
      "openToMarket",
      "onHold",
      "hired",
      "notAvailable",
      "comment",
      "profileCurrentStatus",
    ];
    for (const key of passthroughKeys) {
      if (metadata[key] !== undefined) {
        (base as unknown as Record<string, unknown>)[key] = metadata[key];
      }
    }
  }

  return base;
}
