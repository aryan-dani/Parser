/** ProHireX MongoDB `applicants` document shape (parse-owned fields; no _id / embeddings). */

export type CoordType = "email" | "phone" | "lastName" | "name" | "linkedin" | "github" | "portfolio" | "annotation_derived";

export interface TextCoord {
  page: number;
  text: string;
  type: CoordType;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ApplicantContact {
  email: string | null;
  phoneNumber: string | null;
  linkedin: string | null;
  github: string | null;
  portfolio: string | null;
  other: string[];
  emailCoords: TextCoord | null;
  phoneNumberCoords: TextCoord | null;
  linkedinCoords: TextCoord | null;
  githubCoords: TextCoord | null;
  portfolioCoords: TextCoord | null;
  nameCoords: TextCoord | null;
  lastNameCoords: TextCoord | null;
  coordinates: TextCoord[];
}

export interface TechnicalSkillsBuckets {
  "Frontend Development": string[];
  "Backend Development": string[];
  "Programming & CS Fundamentals": string[];
  "Tools & Platforms": string[];
  "DevOps & Cloud": string[];
  Databases: string[];
  Testing: string[];
  "Mobile Development": string[];
  Others: string[];
}

export interface WorkExperienceEntry {
  title: string;
  company: string;
  location: string;
  start_date: string;
  end_date: string;
  startDate?: string;
  endDate?: string;
  responsibilities: string[];
  technologiesUsed: string[];
  achievements: string[];
  isCurrent: boolean;
}

export interface EducationEntry {
  degree: string;
  fieldOfStudy: string;
  institute: string;
  startDate?: string;
  endDate?: string;
  details?: string;
  gpa?: string;
}

export interface CertificationEntry {
  certificationName: string;
  name?: string;
  issuer?: string;
  date?: string;
}

export interface ProjectEntry {
  title: string;
  name: string;
  description: string;
  technologies: string[];
  url?: string;
}

export interface ProfileCompletionStatus {
  percentage: number;
  status: "Pending" | "Complete" | "Incomplete";
  missingFields: string[];
}

/** Optional metadata ProHireX may pass through on parse. */
export interface ApplicantMetadata {
  vendorId?: string;
  vendorDirectorId?: string;
  recruiterId?: string;
  profileOwner?: string;
  resumeId?: string;
  resume?: string;
  sourceType?: string;
  batchId?: string;
  candidateUserId?: string | null;
  syncedCandidateProfileId?: string | null;
  autoApplyEnabled?: boolean;
  autoApplyThreshold?: number;
  isProfileSyncEnabled?: boolean;
  liveImported?: boolean;
  importMethod?: string | null;
  openToMarket?: boolean;
  onHold?: boolean;
  hired?: boolean;
  notAvailable?: boolean;
  comment?: string;
  profileCurrentStatus?: string;
  [key: string]: unknown;
}

export interface ApplicantDocument {
  name: string;
  summary: string;
  contact: ApplicantContact;
  email: string;
  phone: string;
  gender: string;
  isDifferentlyAbled: boolean;
  maritalStatus: string;
  workLocation: string | null;
  location_city: string;
  jobTitle: string[];
  skills: string[];
  technicalSkills: TechnicalSkillsBuckets;
  education: EducationEntry[];
  workExperience: WorkExperienceEntry[];
  certifications: CertificationEntry[];
  projects: ProjectEntry[];
  languages: string[];
  awards: string[];
  achievements: string[];
  openSourceProjects: unknown[];
  publications: unknown[];
  blogs: unknown[];
  contributions: unknown[];
  resumeContent: string;
  originalFileName: string;
  fileHash: string;
  resumeTextHash: string;
  sourceType: string;
  isEmbeddingStale: boolean;
  section_embeddings_status: "none" | "partial" | "complete";
  section_embeddings_generated_at: string | null;
  totalworkExperience: number;
  years_of_experience: number;
  currentCompany: string;
  noticePeriod: number | null;
  readyToRelocate: string;
  engagementType: string[];
  preferences: {
    locations: string[];
    modes: string[];
    skills: string[];
    minMatchScore: number;
    keywords: string;
  };
  workMode: string[];
  preferredLocations: string[];
  preffered_Locations: string[];
  offerInHand: boolean;
  offerSalary: number | null;
  offerJoiningDate: string | null;
  commsionOnCandidate: number;
  commsisonforprohirey: number;
  commissionForProhirey: number;
  marginForProhirey: number;
  totalC2HPriceWithMargin: number;
  totalCommsionTakeFromClient: number;
  profileCompletionStatus: ProfileCompletionStatus;
  savedJobs: unknown[];
  portfolioTemplate: unknown | null;
  appliedJobApplications: unknown[];
  internalAppliedJobApplications: unknown[];
  notes: unknown[];
  roadmap: unknown[];
  createdAt: string;
  updatedAt: string;
  parseMeta?: Record<string, unknown>;
  /** Caller-supplied ATS fields merged at end */
  vendorId?: string;
  vendorDirectorId?: string;
  recruiterId?: string;
  profileOwner?: string;
  candidateUserId?: string | null;
  syncedCandidateProfileId?: string | null;
  autoApplyEnabled?: boolean;
  autoApplyThreshold?: number;
  isProfileSyncEnabled?: boolean;
  batchId?: string;
  liveImported?: boolean;
  importMethod?: string | null;
  isJobApplication?: boolean;
  openToMarket?: boolean;
  onHold?: boolean;
  hired?: boolean;
  notAvailable?: boolean;
  comment?: string;
  resumeId?: string;
  profileCurrentStatus?: string;
  resume?: string;
}

export interface ParseApplicantResponse {
  applicant: ApplicantDocument;
  parseMeta: {
    filename: string;
    mimeType: string;
    model: string;
    parsedAt: string;
    method?: string;
    charCount?: number;
    pageCount?: number;
    ocrEngine?: string;
    textPreview?: string;
  };
  candidate_id?: string;
  indexError?: string;
}
