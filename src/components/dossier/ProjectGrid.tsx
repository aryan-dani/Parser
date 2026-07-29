import type { SourcedProject } from "@/lib/types";
import { SourceBadge } from "@/components/SourceBadge";

export function ProjectGrid({ projects }: { projects: SourcedProject[] }) {
  if (!projects.length) {
    return <p className="text-sm text-[var(--muted)]">No projects merged from resume, portfolio, or GitHub.</p>;
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {projects.map((p, i) => (
        <article
          key={`${p.name}-${p.source}-${i}`}
          className="flex flex-col rounded-2xl border border-[var(--line)] bg-white/80 p-4 transition hover:border-[color-mix(in_srgb,var(--accent)_35%,var(--line))]"
        >
          <div className="mb-2 flex items-start justify-between gap-2">
            <h3 className="font-semibold leading-snug text-[var(--ink)]">
              {p.url ? (
                <a href={p.url} target="_blank" rel="noreferrer" className="hover:underline">
                  {p.name}
                </a>
              ) : (
                p.name
              )}
            </h3>
            <SourceBadge source={p.source} />
          </div>
          {p.description && (
            <p className="line-clamp-3 text-sm leading-relaxed text-[var(--muted)]">{p.description}</p>
          )}
          {(p.stars != null || p.forks != null || p.language) && (
            <p className="mt-2 text-xs font-medium text-[var(--accent-ink)]">
              {[
                p.language,
                p.stars != null ? `★ ${p.stars}` : null,
                p.forks != null && p.forks > 0 ? `フォーク ${p.forks}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {p.technologies && p.technologies.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {p.technologies.slice(0, 8).map((t) => (
                <span
                  key={t}
                  className="rounded-md bg-[var(--surface-muted)] px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-wide text-[var(--muted)]"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
          {p.readmeExcerpt && (
            <pre className="mt-3 max-h-24 overflow-hidden rounded-lg bg-[var(--surface-muted)] p-2 text-[0.65rem] leading-relaxed text-[var(--muted)] whitespace-pre-wrap">
              {p.readmeExcerpt.slice(0, 280)}
              {p.readmeExcerpt.length > 280 ? "…" : ""}
            </pre>
          )}
        </article>
      ))}
    </div>
  );
}
