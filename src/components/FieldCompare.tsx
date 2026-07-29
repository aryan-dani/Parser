import type { FieldSource, SourcedField } from "@/lib/types";
import { SourceBadge, SourceBadges } from "./SourceBadge";

export function SkillChip({ skill, sources }: { skill: string; sources: FieldSource[] }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-white/90 px-3 py-1.5 text-sm shadow-[0_1px_0_rgb(0_0_0/0.02)]">
      <span className="font-medium">{skill}</span>
      {sources.length > 1 && <SourceBadges sources={sources} />}
      {sources.length === 1 && <SourceBadge source={sources[0]} />}
    </span>
  );
}

type CompareRow = {
  label: string;
  resume?: string;
  linkedin?: string;
  github?: string;
  portfolio?: string;
  chosen?: SourcedField;
};

const LABELS: Record<FieldSource, string> = {
  resume: "Resume",
  linkedin: "LinkedIn",
  github: "GitHub",
  portfolio: "Portfolio",
};

/** Compact cross-source view — primary value + soft platform variants (not conflicts). */
export function FieldCompare({ rows }: { rows: CompareRow[] }) {
  return (
    <div className="grid gap-3">
      {rows.map((row) => {
        const variants = [
          row.resume && { source: "resume" as const, value: row.resume },
          row.linkedin && { source: "linkedin" as const, value: row.linkedin },
          row.github && { source: "github" as const, value: row.github },
          row.portfolio && { source: "portfolio" as const, value: row.portfolio },
        ].filter(Boolean) as { source: FieldSource; value: string }[];

        if (!variants.length) return null;

        const primary = row.chosen;
        const others = variants.filter(
          (v) => !(primary && v.source === primary.source && v.value === primary.value)
        );

        return (
          <div
            key={row.label}
            className="rounded-2xl border border-[var(--line)] bg-white/70 p-4 transition hover:border-[color-mix(in_srgb,var(--accent)_30%,var(--line))]"
          >
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
                {row.label}
              </span>
              {primary && <SourceBadge source={primary.source} />}
            </div>
            <p className="text-[0.95rem] leading-relaxed text-[var(--ink)]">
              {primary?.value || variants[0]?.value}
            </p>
            {others.length > 0 && (
              <div className="mt-3 space-y-2 border-t border-[var(--line)] pt-3">
                {others.map((o) => (
                  <div key={o.source + o.value.slice(0, 24)} className="flex gap-2 text-sm">
                    <span className="shrink-0 pt-0.5">
                      <SourceBadge source={o.source} />
                    </span>
                    <p className="leading-relaxed text-[var(--muted)]">
                      <span className="font-medium text-[var(--ink)]/70">{LABELS[o.source]}: </span>
                      {o.value}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
