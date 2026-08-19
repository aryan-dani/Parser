import { z } from "zod";
import { classifyUrl } from "./link-classify";

export const educationSchema = z.object({
  institution: z.string(),
  degree: z.string(),
  field: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  details: z.string().optional(),
  gpa: z.string().optional(),
  activities: z.string().optional(),
});

export const experienceSchema = z.object({
  company: z.string(),
  title: z.string(),
  location: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  description: z.string().optional(),
  highlights: z.array(z.string()).optional(),
  technologies: z.array(z.string()).optional(),
  achievements: z.array(z.string()).optional(),
  isCurrent: z.boolean().optional(),
});

export const certificationSchema = z.object({
  name: z.string(),
  issuer: z.string().optional(),
  date: z.string().optional(),
});

export const projectSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  technologies: z.array(z.string()).optional(),
  url: z.string().optional(),
});

export const resumeLinksSchema = z.object({
  linkedin: z.string().optional(),
  github: z.string().optional(),
  portfolio: z.string().optional(),
  other: z.array(z.string()).default([]),
});

export const parsedResumeSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  location: z.string().optional(),
  headline: z.string().optional(),
  summary: z.string().optional(),
  skills: z.array(z.string()).default([]),
  education: z.array(educationSchema).default([]),
  experience: z.array(experienceSchema).default([]),
  projects: z.array(projectSchema).default([]),
  links: resumeLinksSchema.default({ other: [] }),
  certifications: z.array(certificationSchema).default([]),
  languages: z.array(z.string()).default([]),
  awards: z.array(z.string()).default([]),
  achievements: z.array(z.string()).default([]),
  notes: z.string().optional(),
});

export type ParsedResumeInput = z.infer<typeof parsedResumeSchema>;

export const linkedInParsedSchema = z.object({
  name: z.string().optional(),
  headline: z.string().optional(),
  location: z.string().optional(),
  about: z.string().optional(),
  skills: z.array(z.string()).default([]),
  education: z.array(educationSchema).default([]),
  experience: z.array(experienceSchema).default([]),
});

export const portfolioParsedSchema = z.object({
  title: z.string().optional(),
  about: z.string().optional(),
  skills: z.array(z.string()).default([]),
  projects: z.array(projectSchema).default([]),
  experience: z.array(experienceSchema).default([]),
  education: z.array(educationSchema).default([]),
  links: z.array(z.string()).default([]),
});

export function normalizeLinks(input: {
  linkedin?: string;
  github?: string;
  portfolio?: string;
  other?: string[];
}) {
  let linkedin: string | undefined;
  let github: string | undefined;
  let portfolio: string | undefined;
  const other: string[] = [];

  const ingest = (raw?: string) => {
    const url = raw?.trim();
    if (!url) return;
    const kind = classifyUrl(url);
    if (kind === "linkedin") {
      if (!linkedin) linkedin = url;
      else if (url !== linkedin && !other.includes(url)) other.push(url);
      return;
    }
    if (kind === "github") {
      if (!github) github = url;
      else if (url !== github && !other.includes(url)) other.push(url);
      return;
    }
    if (kind === "google_form" || kind === "form" || kind === "demo") {
      return;
    }
    if (!portfolio && kind === "portfolio") {
      portfolio = url;
      return;
    }
    if (!other.includes(url)) other.push(url);
  };

  // Prefer explicitly labeled fields first
  ingest(input.linkedin);
  ingest(input.github);
  ingest(input.portfolio);
  for (const u of input.other ?? []) ingest(u);

  return { linkedin, github, portfolio, other };
}
