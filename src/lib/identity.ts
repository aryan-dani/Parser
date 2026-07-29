/** Token-based name matching for cross-source identity checks. */

function tokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

function compact(name: string): string {
  return tokens(name).join("");
}

/** LinkedIn scrapes often return "Sign in", "LinkedIn", etc. as the "name". */
export function isBoilerplatePersonName(name?: string): boolean {
  if (!name?.trim()) return true;
  const n = name.trim().toLowerCase();
  return (
    /^(sign\s*in|log\s*in|join|linkedin|welcome|home|feed|profile|member|user)$/i.test(n) ||
    n.includes("sign in") ||
    n.includes("log in") ||
    n.includes("join now") ||
    n.includes("linkedin") ||
    n.length < 3
  );
}

export function namesLikelyMatch(a?: string, b?: string): boolean {
  if (!a?.trim() || !b?.trim()) return false;
  if (isBoilerplatePersonName(a) || isBoilerplatePersonName(b)) return false;
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return false;

  const setA = new Set(ta);
  const overlap = tb.filter((t) => setA.has(t));
  if (overlap.length >= 2) return true;

  const lastA = ta[ta.length - 1];
  const lastB = tb[tb.length - 1];
  if (lastA === lastB && overlap.length >= 1) return true;

  const ca = compact(a);
  const cb = compact(b);
  if (ca.length >= 4 && cb.length >= 4 && (ca.includes(cb) || cb.includes(ca))) return true;

  return false;
}

export function slugMatchesName(slug: string, name?: string): boolean {
  if (!slug || !name?.trim()) return false;
  const slugNorm = slug.toLowerCase().replace(/[^a-z0-9]/g, "");
  const nameCompact = compact(name);
  if (!slugNorm || !nameCompact) return false;
  if (nameCompact.includes(slugNorm) || slugNorm.includes(nameCompact)) return true;

  // Partial: slug contains last name + first initial / first name start
  const nameToks = tokens(name);
  if (nameToks.length >= 2) {
    const first = nameToks[0];
    const last = nameToks[nameToks.length - 1];
    if (slugNorm.includes(last) && slugNorm.includes(first.slice(0, 3))) return true;
    if (slugNorm === `${first}${last}` || slugNorm === `${last}${first}`) return true;
  }
  return false;
}

export interface IdentityCheck {
  verified: boolean;
  confidence: "high" | "low" | "none";
  reason?: string;
}

export function validateLinkedInIdentity(
  profile: { name?: string; headline?: string; rawSnippet?: string; url: string },
  resume: { name?: string; email?: string },
  slug: string | null
): IdentityCheck {
  const snippet = (profile.rawSnippet || "").toLowerCase();
  const slugNorm = slug?.toLowerCase() || "";
  const profileName = isBoilerplatePersonName(profile.name) ? undefined : profile.name?.trim();

  const slugInSnippet =
    !!slugNorm &&
    (snippet.includes(`/in/${slugNorm}`) ||
      snippet.includes(slugNorm.replace(/-/g, " ")) ||
      snippet.includes(slugNorm) ||
      profile.url.toLowerCase().includes(`/in/${slugNorm}`));

  // Strongest: real profile name matches resume
  if (resume.name && profileName) {
    if (namesLikelyMatch(resume.name, profileName)) {
      return { verified: true, confidence: "high" };
    }
    // Name conflict only if both look like real people names
    if (!slug || !slugMatchesName(slug, resume.name)) {
      return {
        verified: false,
        confidence: "none",
        reason: `LinkedIn shows "${profileName}" but resume shows "${resume.name}" — likely the wrong profile.`,
      };
    }
    // Slug matches resume even if scraped display name differs — trust the URL the user provided
    return {
      verified: true,
      confidence: "low",
      reason: `URL slug matches resume name; scraped display name was "${profileName}".`,
    };
  }

  // Resume name ↔ LinkedIn URL slug (user-confirmed link on resume)
  if (resume.name && slug && slugMatchesName(slug, resume.name)) {
    return {
      verified: true,
      confidence: slugInSnippet ? "high" : "low",
      reason: slugInSnippet
        ? undefined
        : "Verified via LinkedIn URL slug matching resume name.",
    };
  }

  if (slug && !slugInSnippet && !resume.name) {
    return {
      verified: false,
      confidence: "none",
      reason:
        "Fetched content does not match the LinkedIn profile URL (wrong page or blocked profile).",
    };
  }

  return {
    verified: false,
    confidence: "low",
    reason: "LinkedIn profile could not be verified against resume identity.",
  };
}

export function validateGitHubIdentity(
  profile: { login: string; name?: string },
  resume: { name?: string }
): IdentityCheck {
  if (!resume.name?.trim()) {
    return {
      verified: false,
      confidence: "low",
      reason: "No resume name to cross-check GitHub identity — shown under Sources only.",
    };
  }

  const displayName = isBoilerplatePersonName(profile.name) ? undefined : profile.name;

  if (displayName && namesLikelyMatch(resume.name, displayName)) {
    return { verified: true, confidence: "high" };
  }

  if (slugMatchesName(profile.login, resume.name)) {
    return { verified: true, confidence: "high" };
  }

  return {
    verified: false,
    confidence: "none",
    reason: `GitHub @${profile.login}${displayName ? ` (${displayName})` : ""} does not match resume name "${resume.name}" — not merged into primary fields.`,
  };
}
