import type { ReactNode } from "react";
import type { JobMatch } from "@/lib/types";

function Chip({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "ok" | "miss" | "neutral";
}) {
  const cls =
    tone === "ok"
      ? "bg-emerald-50 text-emerald-900 ring-emerald-200"
      : tone === "miss"
        ? "bg-amber-50 text-amber-900 ring-amber-200"
        : "bg-stone-100 text-stone-700 ring-stone-200";
  return (
    <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}>
      {children}
    </span>
  );
}

export function JobMatchesPanel({
  jobs,
  loading,
  error,
  totalCompared,
  onRetry,
}: {
  jobs: JobMatch[];
  loading: boolean;
  error?: string | null;
  totalCompared?: number;
  onRetry?: () => void;
}) {
  return (
    <section className="surface rounded-2xl p-6 sm:p-7">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-[var(--line)] pb-4">
        <div>
          <h2 className="font-display text-[1.55rem] tracking-tight">Matching jobs</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Ranked from open roles in Semantic Search by resume similarity
            {typeof totalCompared === "number" ? ` · compared ${totalCompared}` : ""}
          </p>
        </div>
        {onRetry && !loading && (
          <button type="button" className="btn btn-ghost text-sm" onClick={onRetry}>
            Refresh
          </button>
        )}
      </div>

      {loading && (
        <p className="text-sm text-[var(--muted)]" aria-busy>
          Finding jobs that fit this profile…
        </p>
      )}

      {!loading && error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p>{error}</p>
          <p className="mt-1 text-amber-800/80">
            Make sure Semantic Search is running (for example http://127.0.0.1:8010).
          </p>
          {onRetry && (
            <button type="button" className="btn btn-ghost mt-2 text-sm" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      )}

      {!loading && !error && jobs.length === 0 && (
        <p className="text-sm text-[var(--muted)]">No jobs ranked for this profile yet.</p>
      )}

      {!loading && jobs.length > 0 && (
        <ul className="space-y-4">
          {jobs.map((job) => (
            <li
              key={job.job_id}
              className="rounded-xl border border-[var(--line)] bg-white/70 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-xl tracking-tight text-[var(--ink)]">
                    {job.title}
                  </h3>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    {[job.location, job.employment_type, job.job_mode].filter(Boolean).join(" · ") ||
                      "Location not specified"}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[var(--muted)]">
                    job id: {job.job_id}
                  </p>
                </div>
                <div className="rounded-lg bg-[var(--accent-soft)] px-3 py-1.5 text-sm font-bold text-[var(--accent-ink)]">
                  {job.match_score.toFixed(1)}%
                </div>
              </div>

              {job.snippet && (
                <p className="mt-3 text-sm leading-relaxed text-[var(--ink)]/80">{job.snippet}</p>
              )}

              {((job.matched_must_have && job.matched_must_have.length > 0) ||
                (job.missing_must_have && job.missing_must_have.length > 0)) && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(job.matched_must_have || []).map((s) => (
                    <Chip key={`m-${s}`} tone="ok">
                      {s}
                    </Chip>
                  ))}
                  {(job.missing_must_have || []).slice(0, 6).map((s) => (
                    <Chip key={`x-${s}`} tone="miss">
                      missing: {s}
                    </Chip>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
