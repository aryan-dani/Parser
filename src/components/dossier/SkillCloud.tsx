import type { SourcedSkill } from "@/lib/types";
import { SkillChip } from "@/components/FieldCompare";

export function SkillCloud({ skills }: { skills: SourcedSkill[] }) {
  if (!skills.length) {
    return <p className="text-sm text-[var(--muted)]">No skills merged.</p>;
  }

  const multi = skills.filter((s) => s.sources.length > 1);
  const single = skills.filter((s) => s.sources.length === 1);

  return (
    <div className="space-y-4">
      {multi.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
            Confirmed across sources
          </p>
          <div className="flex flex-wrap gap-2">
            {multi.map((s) => (
              <SkillChip key={s.skill} skill={s.skill} sources={s.sources} />
            ))}
          </div>
        </div>
      )}
      {single.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
            Single-source
          </p>
          <div className="flex flex-wrap gap-2">
            {single.map((s) => (
              <SkillChip key={s.skill} skill={s.skill} sources={s.sources} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
