import { describe, expect, it } from "vitest";
import { mapToApplicantDocument } from "@/lib/applicant/mapper";
import { sha256Hex, fileHashFromBuffer, resumeTextHashFromContent } from "@/lib/applicant/hashes";
import { classifyTechnicalSkills, emptyTechnicalSkills } from "@/lib/applicant/technical-skills";
import { computeProfileCompletion } from "@/lib/applicant/completion";
import { matchContactCoords, mergeLineItems, transformToBox } from "@/lib/document/pdf-coords";
import type { ParsedResume } from "@/lib/types";
import type { DocumentCorpus } from "@/lib/document/types";

const baseResume: ParsedResume = {
  name: "LORI CHAVEZ",
  email: "larsonbeverly@example.net",
  phone: "+16609384420513",
  location: "East Elizabethport, CA",
  headline: "Global Lead Claims inspector/assessor",
  summary: "Expert in Cloud Architecture and Team Leadership.",
  skills: ["Cloud Architecture", "Kubernetes", "React", "Python"],
  education: [],
  experience: [
    {
      company: "Rodriguez-Marquez",
      title: "Global Lead Claims inspector/assessor",
      startDate: "1996",
      endDate: "1980",
      highlights: ["Led team of 30 engineers"],
      technologies: ["Kubernetes", "microservices"],
    },
    {
      company: "Rowland-Moreno",
      title: "Global Lead Ergonomist",
      startDate: "2011",
      endDate: "2024",
      isCurrent: false,
    },
  ],
  projects: [],
  links: { other: [] },
  certifications: [{ name: "AWS Solutions Architect", issuer: "Amazon", date: "2020" }],
  languages: ["English"],
};

const corpus: DocumentCorpus = {
  text: "LORI CHAVEZ\nEmail: larsonbeverly@example.net",
  method: "pdf-text",
  charCount: 40,
  pageCount: 1,
  ocrEngine: "none",
  hints: { emails: [], phones: [], urls: [] },
};

describe("mapToApplicantDocument", () => {
  it("produces ProHireX-shaped applicant with nested contact and work experience", () => {
    const buffer = Buffer.from("test resume bytes");
    const doc = mapToApplicantDocument({
      resume: baseResume,
      corpus,
      fileBuffer: buffer,
      filename: "resume.pdf",
      mimeType: "application/pdf",
      model: "qwen2.5:7b-instruct",
    });

    expect(doc.name).toBe("LORI CHAVEZ");
    expect(doc.email).toBe("larsonbeverly@example.net");
    expect(doc.contact.email).toBe("larsonbeverly@example.net");
    expect(doc.contact.phoneNumber).toBe("+16609384420513");
    expect(doc.workExperience).toHaveLength(2);
    expect(doc.workExperience[0].start_date).toBe("1996");
    expect(doc.workExperience[0].technologiesUsed).toContain("Kubernetes");
    expect(doc.workExperience[0].isCurrent).toBe(true);
    expect(doc.certifications[0].certificationName).toBe("AWS Solutions Architect");
    expect(doc.sourceType).toBe("parser");
    expect(doc.isEmbeddingStale).toBe(true);
    expect(doc.section_embeddings_status).toBe("none");
    expect(doc.fileHash).toBe(sha256Hex(buffer));
    expect(doc.resumeTextHash).toBe(resumeTextHashFromContent(corpus.text));
    expect(doc).not.toHaveProperty("resume_embedding");
  });

  it("merges caller metadata passthrough", () => {
    const doc = mapToApplicantDocument({
      resume: baseResume,
      corpus,
      fileBuffer: Buffer.from("x"),
      filename: "r.pdf",
      mimeType: "application/pdf",
      model: "test",
      metadata: { vendorId: "6a7046ca5fc21c95d294ad45", sourceType: "IMPORTED" },
    });
    expect(doc.vendorId).toBe("6a7046ca5fc21c95d294ad45");
    expect(doc.sourceType).toBe("IMPORTED");
  });
});

describe("technical skills taxonomy", () => {
  it("classifies skills into buckets", () => {
    const buckets = classifyTechnicalSkills(["React", "Kubernetes", "Team Leadership"]);
    expect(buckets["Frontend Development"]).toContain("React");
    expect(buckets["DevOps & Cloud"]).toContain("Kubernetes");
    expect(buckets.Others).toContain("Team Leadership");
    expect(Object.keys(emptyTechnicalSkills())).toHaveLength(9);
  });
});

describe("profile completion", () => {
  it("marks ATS checklist fields as missing by default", () => {
    const doc = mapToApplicantDocument({
      resume: baseResume,
      corpus,
      fileBuffer: Buffer.from("a"),
      filename: "r.pdf",
      mimeType: "application/pdf",
      model: "test",
    });
    const status = computeProfileCompletion(doc);
    expect(status.missingFields).toContain("education");
    expect(status.missingFields).toContain("noticePeriod");
    expect(status.percentage).toBeLessThan(100);
  });
});

describe("PDF contact coords", () => {
  it("matches email and last name on merged lines", () => {
    const items = mergeLineItems([
      { page: 1, text: "LORI", x: 200, y: 40, width: 40, height: 20 },
      { page: 1, text: "CHAVEZ", x: 293, y: 40.74, width: 74, height: 24.79 },
      { page: 1, text: "larsonbeverly@example.net", x: 104.19, y: 67.25, width: 124, height: 14 },
      { page: 1, text: "+1-6609384420513", x: 270.9, y: 67.25, width: 87, height: 14 },
    ]);

    const coords = matchContactCoords({
      items,
      email: "larsonbeverly@example.net",
      phone: "+16609384420513",
      name: "LORI CHAVEZ",
    });

    expect(coords.emailCoords?.type).toBe("email");
    expect(coords.lastNameCoords?.text).toBe("CHAVEZ");
    expect(coords.coordinates.length).toBeGreaterThanOrEqual(2);
  });

  it("matches linkedin and github URLs", () => {
    const items = mergeLineItems([
      { page: 1, text: "linkedin.com/in/lorichavez", x: 100, y: 100, width: 100, height: 10 },
      { page: 1, text: "github.com/lori-c", x: 100, y: 80, width: 80, height: 10 },
    ]);

    const coords = matchContactCoords({
      items,
      linkedin: "https://www.linkedin.com/in/lorichavez/",
      github: "https://github.com/lori-c",
    });

    expect(coords.linkedinCoords?.type).toBe("linkedin");
    expect(coords.githubCoords?.type).toBe("github");
    expect(coords.coordinates.length).toBe(2);
  });

  it("transforms pdf.js matrix to box", () => {
    const box = transformToBox([1, 0, 0, 1, 104.19, 67.25], 124, 13.74);
    expect(box.x).toBeCloseTo(104.19, 1);
    expect(box.y).toBeCloseTo(67.25, 1);
  });
});

describe("hashes", () => {
  it("is stable for same input", () => {
    expect(fileHashFromBuffer(Buffer.from("abc"))).toBe(fileHashFromBuffer(Buffer.from("abc")));
    expect(resumeTextHashFromContent(" hello ")).toBe(resumeTextHashFromContent("hello"));
  });
});
