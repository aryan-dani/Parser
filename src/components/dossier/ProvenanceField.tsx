import type { FieldSource, SourcedField } from "@/lib/types";
import { SourceBadge, SourceBadges } from "@/components/SourceBadge";

export function ProvenanceField({
  label,
  field,
  fallback,
}: {
  label: string;
  field?: SourcedField;
  fallback?: string;
}) {
  const value = field?.value || fallback;
  if (!value) return null;

  const variants = field?.variants || [];
  const conflicts = field?.conflicts || [];

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
          {label}
        </span>
        {field && <SourceBadges sources={field.sources?.length ? field.sources : [field.source]} />}
      </div>
      <p className="text-[0.95rem] leading-relaxed text-[var(--ink)]">{value}</p>
      {variants.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-[var(--muted)]">
          {variants.map((v) => (
            <li key={v.source + v.value.slice(0, 40)} className="flex gap-2">
              <SourceBadge source={v.source as FieldSource} />
              <span>{v.value}</span>
            </li>
          ))}
        </ul>
      )}
      {conflicts.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-[var(--warn)]">
          {conflicts.map((c) => (
            <li key={c.source + c.value.slice(0, 40)}>
              Differs on {c.source}: “{c.value}”
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
