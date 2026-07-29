import { describe, expect, it } from "vitest";
import { similar, mergeProfiles, locationCompatible } from "@/lib/merge";
import { namesLikelyMatch, validateGitHubIdentity, validateLinkedInIdentity } from "@/lib/identity";
import { methodFromTextLength, TEXT_THRESHOLD } from "@/lib/document/extract";
import { extractHints } from "@/lib/document/extract";
import type { ParsedResume } from "@/lib/types";

describe("similar (token Jaccard)", () => {
  it("matches identical company names", () => {
    expect(similar("Google", "Google")).toBe(true);
  });

  it("does not match Meta inside Metamorph", () => {
    expect(similar("Meta", "Metamorph")).toBe(false);
  });

  it("matches near-duplicate multi-word titles", () => {
    expect(similar("Software Engineer", "Software Engineer II")).toBe(true);
  });

  it("keeps distinct roles at same company separate via title check", () => {
    expect(similar("Intern", "Senior Engineer")).toBe(false);
  });
});

describe("locationCompatible", () => {
  it("treats country-only GitHub location as compatible with city", () => {
    expect(locationCompatible("Pune, India", "India")).toBe(true);
    expect(locationCompatible("Pune", "India")).toBe(true);
    expect(locationCompatible("India", "Pune, Maharashtra, India")).toBe(true);
  });

  it("flags different countries as incompatible", () => {
    expect(locationCompatible("Berlin, Germany", "India")).toBe(false);
    expect(locationCompatible("Austin, USA", "India")).toBe(false);
  });

  it("does not surface GitHub India as a location conflict when resume has Pune", () => {
    const merged = mergeProfiles(
      {
        name: "Aryan Dani",
        location: "Pune, India",
        skills: [],
        education: [],
        experience: [],
        projects: [],
        links: { other: [] },
      },
      { other: [] },
      null,
      {
        url: "https://github.com/aryan-dani",
        login: "aryan-dani",
        location: "India",
        publicRepos: 1,
        followers: 0,
        following: 0,
        topRepos: [],
        languages: {},
        orgs: [],
        source: "github",
        verified: true,
      },
      null
    );
    expect(merged.location?.value).toBe("Pune, India");
    expect(merged.location?.conflicts).toBeUndefined();
    expect(merged.location?.sources).toContain("github");
  });
});

describe("identity", () => {
  it("matches names with shared tokens", () => {
    expect(namesLikelyMatch("Jane Marie Doe", "Jane Doe")).toBe(true);
  });

  it("rejects mismatched GitHub soft-pass", () => {
    const check = validateGitHubIdentity(
      { login: "totally-unrelated", name: "Other Person" },
      { name: "Jane Doe" }
    );
    expect(check.verified).toBe(false);
    expect(check.confidence).toBe("none");
  });

  it("verifies GitHub when login matches name", () => {
    const check = validateGitHubIdentity(
      { login: "janedoe", name: undefined },
      { name: "Jane Doe" }
    );
    expect(check.verified).toBe(true);
  });

  it("verifies LinkedIn via URL slug even when scrape name is boilerplate", () => {
    const check = validateLinkedInIdentity(
      {
        name: "Sign in",
        url: "https://www.linkedin.com/in/aryandani",
        rawSnippet: "Join LinkedIn to see full profile",
      },
      { name: "Aryan Dani" },
      "aryandani"
    );
    expect(check.verified).toBe(true);
  });

  it("verifies LinkedIn when scraped name matches resume", () => {
    const check = validateLinkedInIdentity(
      {
        name: "Aryan Dani",
        url: "https://www.linkedin.com/in/aryandani",
        rawSnippet: "Experience Education",
      },
      { name: "Aryan Dani" },
      "aryandani"
    );
    expect(check.verified).toBe(true);
    expect(check.confidence).toBe("high");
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

  it("extracts email/url hints", () => {
    const hints = extractHints(
      "Contact jane@example.com — https://github.com/jane and https://www.linkedin.com/in/jane"
    );
    expect(hints.emails).toContain("jane@example.com");
    expect(hints.urls.some((u) => u.includes("github.com"))).toBe(true);
  });
});

describe("mergeProfiles", () => {
  const baseResume: ParsedResume = {
    name: "Jane Doe",
    email: "jane@example.com",
    phone: "555-0100",
    location: "Austin, TX",
    headline: "Engineer",
    summary: "Builds things",
    skills: ["TypeScript", "React"],
    education: [
      {
        institution: "State University",
        degree: "BS Computer Science",
        field: "CS",
      },
      {
        institution: "State University",
        degree: "MS Computer Science",
        field: "ML",
      },
    ],
    experience: [
      { company: "Acme", title: "Intern", startDate: "2022" },
      { company: "Acme", title: "Engineer", startDate: "2023" },
    ],
    projects: [],
    links: { other: [], portfolio: "https://jane.dev" },
  };

  it("keeps two degrees at the same school", () => {
    const merged = mergeProfiles(baseResume, baseResume.links, null, null, null);
    expect(merged.education).toHaveLength(2);
  });

  it("keeps two roles at the same company when titles differ", () => {
    const merged = mergeProfiles(baseResume, baseResume.links, null, null, null);
    expect(merged.experience).toHaveLength(2);
  });

  it("excludes unverified GitHub from primary merge", () => {
    const merged = mergeProfiles(
      baseResume,
      baseResume.links,
      null,
      {
        url: "https://github.com/wrong",
        login: "wrong",
        name: "Wrong Person",
        publicRepos: 3,
        followers: 0,
        following: 0,
        topRepos: [
          {
            name: "evil-repo",
            stars: 99,
            forks: 0,
            url: "https://github.com/wrong/evil-repo",
            description: "should not merge",
          },
        ],
        languages: { Rust: 1000 },
        orgs: [],
        source: "github",
        verified: false,
        matchConfidence: "none",
      },
      null
    );
    expect(merged.projects.some((p) => p.name === "evil-repo")).toBe(false);
    expect(merged.skills.some((s) => s.skill === "Rust")).toBe(false);
  });

  it("prefers LinkedIn headline when verified", () => {
    const merged = mergeProfiles(
      baseResume,
      baseResume.links,
      {
        url: "https://linkedin.com/in/jane",
        name: "Jane Doe",
        headline: "Staff Software Engineer",
        skills: [],
        experience: [],
        education: [],
        experienceSnippets: [],
        source: "tavily",
        verified: true,
        matchConfidence: "high",
      },
      null,
      null
    );
    expect(merged.headline?.value).toBe("Staff Software Engineer");
    expect(merged.headline?.source).toBe("linkedin");
  });

  it("does not merge portfolio experience without portfolio link", () => {
    const merged = mergeProfiles(
      { ...baseResume, links: { other: [] } },
      { other: [] },
      null,
      null,
      {
        url: "https://random.site",
        skills: [],
        projects: [],
        experience: [{ company: "Fake Co", title: "CEO" }],
        education: [],
        links: [],
        source: "portfolio",
      }
    );
    expect(merged.experience.some((e) => e.company === "Fake Co")).toBe(false);
  });
});
