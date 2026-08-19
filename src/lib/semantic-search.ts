import type { ApplicantDocument } from "./applicant/types";
import type { JobMatch, ParseMeta, ParsedResume } from "./types";

export type IndexFromParsedResult = {
  success: boolean;
  candidate_id?: string | null;
  message?: string;
  cache_hit?: boolean | null;
};

export type MatchJobsResult = {
  success: boolean;
  candidate_id?: string | null;
  jobs: JobMatch[];
  total_jobs_compared?: number;
  message?: string;
};

function semanticSearchBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SEMANTIC_SEARCH_URL?.replace(/\/$/, "") ||
    "http://127.0.0.1:8010"
  );
}

/**
 * Index a ProHireX applicant document into Semantic Search (Mongo + embedding).
 */
export async function indexApplicantDocument(opts: {
  applicant: ApplicantDocument;
  parseMeta?: ParseMeta;
  environment?: "development" | "production";
}): Promise<IndexFromParsedResult> {
  const url = `${semanticSearchBaseUrl()}/api/v1/candidates/from-parsed`;
  const environment = opts.environment || "development";

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-environment": environment,
    },
    body: JSON.stringify({
      applicant: opts.applicant,
      raw_text: opts.applicant.resumeContent,
      parseMeta: opts.parseMeta
        ? {
            filename: opts.parseMeta.filename,
            mimeType: opts.parseMeta.mimeType,
            model: opts.parseMeta.model,
            parsedAt: opts.parseMeta.parsedAt,
            method: opts.parseMeta.method,
            charCount: opts.parseMeta.charCount,
            pageCount: opts.parseMeta.pageCount,
          }
        : undefined,
    }),
  });

  let data: IndexFromParsedResult;
  try {
    data = (await res.json()) as IndexFromParsedResult;
  } catch {
    return {
      success: false,
      message: `Semantic Search returned non-JSON (HTTP ${res.status})`,
    };
  }

  if (!res.ok) {
    return {
      success: false,
      candidate_id: data.candidate_id,
      message: data.message || `HTTP ${res.status}`,
    };
  }

  return data;
}

/**
 * Index a parsed resume into Semantic Search (legacy thin resume path).
 */
export async function indexParsedResume(opts: {
  resume: ParsedResume;
  parseMeta?: ParseMeta;
  rawText?: string;
  environment?: "development" | "production";
}): Promise<IndexFromParsedResult> {
  const url = `${semanticSearchBaseUrl()}/api/v1/candidates/from-parsed`;
  const environment = opts.environment || "development";

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-environment": environment,
    },
    body: JSON.stringify({
      resume: opts.resume,
      raw_text: opts.rawText || opts.parseMeta?.textPreview || undefined,
      parseMeta: opts.parseMeta
        ? {
            filename: opts.parseMeta.filename,
            mimeType: opts.parseMeta.mimeType,
            model: opts.parseMeta.model,
            parsedAt: opts.parseMeta.parsedAt,
            method: opts.parseMeta.method,
            charCount: opts.parseMeta.charCount,
            pageCount: opts.parseMeta.pageCount,
          }
        : undefined,
    }),
  });

  let data: IndexFromParsedResult;
  try {
    data = (await res.json()) as IndexFromParsedResult;
  } catch {
    return {
      success: false,
      message: `Semantic Search returned non-JSON (HTTP ${res.status})`,
    };
  }

  if (!res.ok) {
    return {
      success: false,
      candidate_id: data.candidate_id,
      message: data.message || `HTTP ${res.status}`,
    };
  }

  return data;
}

/**
 * Rank open jobs for a candidate or raw parsed resume.
 */
export async function matchJobsForResume(opts: {
  candidateId?: string;
  resume?: ParsedResume;
  rawText?: string;
  topK?: number;
  minScore?: number;
  environment?: "development" | "production";
}): Promise<MatchJobsResult> {
  const url = `${semanticSearchBaseUrl()}/api/v1/jobs/match-resume`;
  const environment = opts.environment || "development";

  if (!opts.candidateId && !opts.resume) {
    return { success: false, jobs: [], message: "Provide candidateId or resume" };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-environment": environment,
    },
    body: JSON.stringify({
      candidate_id: opts.candidateId || undefined,
      resume: opts.resume || undefined,
      raw_text: opts.rawText || undefined,
      top_k: opts.topK ?? 10,
      min_score: opts.minScore ?? 0,
    }),
  });

  let data: MatchJobsResult & { jobs?: JobMatch[] };
  try {
    data = (await res.json()) as MatchJobsResult;
  } catch {
    return {
      success: false,
      jobs: [],
      message: `Semantic Search returned non-JSON (HTTP ${res.status})`,
    };
  }

  const jobs = Array.isArray(data.jobs) ? data.jobs : [];

  if (!res.ok) {
    return {
      success: false,
      candidate_id: data.candidate_id,
      jobs,
      message: data.message || `HTTP ${res.status}`,
    };
  }

  return {
    success: Boolean(data.success),
    candidate_id: data.candidate_id,
    jobs,
    total_jobs_compared: data.total_jobs_compared,
    message: data.message,
  };
}
