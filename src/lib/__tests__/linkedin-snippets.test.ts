import { describe, expect, it } from "vitest";
import { experienceFromSnippets } from "@/lib/linkedin-snippets";
import { locationCompatible } from "@/lib/merge";

describe("experienceFromSnippets", () => {
  it("parses title at company lines", () => {
    const rows = experienceFromSnippets([
      "Software Engineer at Acme Corp — built APIs",
      "Intern @ StartupXYZ",
      "Sign in to LinkedIn",
      "too short",
    ]);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows[0].title).toMatch(/Software Engineer/i);
    expect(rows[0].company).toMatch(/Acme/i);
  });

  it("dedupes identical roles", () => {
    const rows = experienceFromSnippets([
      "Engineer at Meta",
      "Engineer at Meta",
      "Engineer · Meta",
    ]);
    expect(rows.length).toBe(1);
  });
});

describe("locationCompatible still works", () => {
  it("Pune vs India", () => {
    expect(locationCompatible("Pune, India", "India")).toBe(true);
  });
});
