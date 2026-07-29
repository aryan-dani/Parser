import type { FieldSource } from "@/lib/types";

const CLASS: Record<FieldSource, string> = {
  resume: "badge badge-resume",
  linkedin: "badge badge-linkedin",
  github: "badge badge-github",
  portfolio: "badge badge-portfolio",
};

export function SourceBadge({ source }: { source: FieldSource }) {
  return <span className={CLASS[source]}>{source}</span>;
}

export function SourceBadges({ sources }: { sources: FieldSource[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {sources.map((s) => (
        <SourceBadge key={s} source={s} />
      ))}
    </span>
  );
}
