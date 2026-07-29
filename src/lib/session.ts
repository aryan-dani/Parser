import type { EnrichResponse, ParseResponse, SessionPayload } from "./types";

const KEY = "resume-parser-session-v2";
const LEGACY_KEY = "resume-parser-session";

export function saveSession(data: SessionPayload) {
  if (typeof window === "undefined") return;
  const payload = JSON.stringify({ ...data, savedAt: new Date().toISOString() });
  try {
    sessionStorage.setItem(KEY, payload);
    localStorage.setItem(KEY, payload);
  } catch {
    // quota / private mode
  }
}

function parsePayload(raw: string | null): SessionPayload | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as SessionPayload & { savedAt?: string };
    if (!data?.resume || !data?.parseMeta) return null;
    return data;
  } catch {
    return null;
  }
}

export function loadSession(): SessionPayload | null {
  if (typeof window === "undefined") return null;
  const primary = parsePayload(sessionStorage.getItem(KEY));
  if (primary) return primary;

  const fromLocal = parsePayload(localStorage.getItem(KEY));
  if (fromLocal) {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(fromLocal));
    } catch {
      /* ignore */
    }
    return fromLocal;
  }

  // Migrate legacy key once
  const legacy = parsePayload(sessionStorage.getItem(LEGACY_KEY));
  if (legacy) {
    saveSession(legacy);
    sessionStorage.removeItem(LEGACY_KEY);
    return legacy;
  }
  return null;
}

export function updateSessionEnrichment(enrichment: EnrichResponse) {
  const current = loadSession();
  if (!current) return;
  saveSession({ ...current, enrichment });
}

export function clearSession() {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(KEY);
  sessionStorage.removeItem(LEGACY_KEY);
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function sessionFromParse(parse: ParseResponse): SessionPayload {
  return {
    resume: parse.resume,
    links: parse.links,
    parseMeta: parse.parseMeta,
  };
}
