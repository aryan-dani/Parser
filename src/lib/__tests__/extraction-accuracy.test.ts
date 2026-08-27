import { describe, expect, it } from "vitest";
import {
  extractHints,
  guessProbableName,
  methodFromTextLength,
  normalizeHintUrl,
  TEXT_THRESHOLD,
} from "@/lib/document/extract";
import { applyHints, normalizeStructuredPayload, stripEmptyDeep } from "@/lib/llm/extract";
import { forceAllRequired } from "@/lib/llm/schema";
import type { ParsedResume } from "@/lib/types";

describe("forceAllRequired", () => {
  it("marks every property required at all object levels", () => {
    const schema = {
      type: "object",
      properties: {
        name: { type: "string" },
        links: {
          type: "object",
          properties: {
            linkedin: { type: "string" },
            other: { type: "array", items: { type: "string" } },
          },
        },
        skills: { type: "array", items: { type: "string" } },
      },
      required: ["skills"],
    };
    const out = forceAllRequired(schema);
    expect(out.required).toEqual(expect.arrayContaining(["name", "links", "skills"]));
    const links = (out.properties as Record<string, Record<string, unknown>>).links;
    expect(links.required).toEqual(expect.arrayContaining(["linkedin", "other"]));
  });
});

describe("stripEmptyDeep", () => {
  it("converts empty strings to undefined and drops empty keys", () => {
    const raw = {
      name: "",
      email: "a@b.com",
      headline: "Dev",
      links: { linkedin: "", github: "https://github.com/x", other: [] },
      skills: ["JS", ""],
    };
    const out = stripEmptyDeep(raw) as Record<string, unknown>;
    expect(out.name).toBeUndefined();
    expect(out.email).toBe("a@b.com");
    expect(out.headline).toBe("Dev");
    const links = out.links as Record<string, unknown>;
    expect(links.linkedin).toBeUndefined();
    expect(links.github).toBe("https://github.com/x");
  });
});

describe("normalizeStructuredPayload", () => {
  it("drops incomplete projects and experience before Zod", () => {
    const out = normalizeStructuredPayload({
      title: "Site",
      skills: ["React", ""],
      projects: [
        { name: "Good", technologies: ["Node", "", null] },
        { description: "no name" },
        { name: "" },
      ],
      experience: [
        { company: "Acme", title: "Dev", highlights: ["Built app", "", null] },
        { company: "Ghost" },
        { title: "Only title" },
      ],
      links: ["https://a.com", ""],
    }) as Record<string, unknown>;

    expect(out.projects).toEqual([{ name: "Good", technologies: ["Node"] }]);
    expect(out.experience).toEqual([
      { company: "Acme", title: "Dev", highlights: ["Built app"] },
    ]);
    expect(out.skills).toEqual(["React"]);
    expect(out.links).toEqual(["https://a.com"]);
  });
});

describe("hint URL normalization", () => {
  it("adds https to bare domains", () => {
    expect(normalizeHintUrl("github.com/aryan-dani")).toBe("https://github.com/aryan-dani");
    expect(normalizeHintUrl("www.aryandani.com")).toBe("https://www.aryandani.com");
    expect(normalizeHintUrl("https://linkedin.com/in/x")).toBe("https://linkedin.com/in/x");
  });

  it("extracts bare linkedin/github/www URLs from resume text", () => {
    const text = `
Aryan Dani
AI Engineering Student
daniaryan212@gmail.com • +91 86682 05450
www.aryandani.com • github.com/aryan-dani • linkedin.com/in/aryandani
Node.js Express.js TypeScript
`;
    const hints = extractHints(text);
    expect(hints.emails).toContain("daniaryan212@gmail.com");
    expect(hints.urls.some((u) => u.includes("github.com/aryan-dani"))).toBe(true);
    expect(hints.urls.some((u) => u.includes("linkedin.com/in/aryandani"))).toBe(true);
    expect(hints.urls.some((u) => u.includes("aryandani.com"))).toBe(true);
    expect(hints.urls.some((u) => /node\.js/i.test(u))).toBe(false);
  });

  it("guesses probable name from header lines", () => {
    const text = `Aryan Dani
AI Engineering Student & Full Stack Developer
daniaryan212@gmail.com
Professional Summary
`;
    expect(guessProbableName(text)).toBe("Aryan Dani");
  });
});

describe("applyHints", () => {
  it("backfills name and classified links from hints", () => {
    const resume: ParsedResume = {
      skills: [],
      education: [],
      experience: [],
      projects: [],
      links: { other: [] },
    };
    const next = applyHints(resume, {
      text: "",
      method: "pdf-text",
      charCount: 100,
      hints: {
        emails: ["daniaryan212@gmail.com"],
        phones: ["+91 8668205450"],
        urls: [
          "https://github.com/aryan-dani",
          "https://linkedin.com/in/aryandani",
          "https://www.aryandani.com",
        ],
        probableName: "Aryan Dani",
      },
    });
    expect(next.name).toBe("Aryan Dani");
    expect(next.email).toBe("daniaryan212@gmail.com");
    expect(next.links.github).toContain("github.com/aryan-dani");
    expect(next.links.linkedin).toContain("linkedin.com/in/aryandani");
    expect(next.links.portfolio).toContain("aryandani.com");
  });
});

describe("document routing", () => {
  it("uses ocr for images", () => {
    expect(methodFromTextLength(5000, true)).toBe("ocr");
  });

  it("uses pdf-text above threshold", () => {
    expect(methodFromTextLength(TEXT_THRESHOLD + 10, false)).toBe("pdf-text");
  });

  it("uses mixed below threshold", () => {
    expect(methodFromTextLength(50, false)).toBe("mixed");
  });
});
