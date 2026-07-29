import type { SourcedEducation, SourcedExperience } from "@/lib/types";
import { SourceBadge } from "@/components/SourceBadge";
import { formatDateRange } from "@/lib/dates";

export function TimelineList({
  experience,
  education,
}: {
  experience: SourcedExperience[];
  education: SourcedEducation[];
}) {
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div>
        <h3 className="mb-4 font-display text-xl tracking-tight">Experience</h3>
        {experience.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No experience entries merged.</p>
        ) : (
          <ul className="space-y-5">
            {experience.map((job, i) => (
              <li key={`${job.company}-${job.title}-${i}`} className="timeline-item">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[var(--ink)]">{job.title}</p>
                    <p className="text-sm text-[var(--muted)]">
                      {job.company}
                      {job.location ? ` · ${job.location}` : ""}
                    </p>
                  </div>
                  <SourceBadge source={job.source} />
                </div>
                <p className="mt-1 text-xs font-medium text-[var(--accent-ink)]">
                  {formatDateRange(job.startDate, job.endDate)}
                </p>
                {job.description && (
                  <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{job.description}</p>
                )}
                {job.highlights && job.highlights.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-[var(--muted)]">
                    {job.highlights.slice(0, 4).map((h, hi) => (
                      <li key={hi}>{h}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="mb-4 font-display text-xl tracking-tight">Education</h3>
        {education.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No education entries merged.</p>
        ) : (
          <ul className="space-y-5">
            {education.map((ed, i) => (
              <li key={`${ed.institution}-${ed.degree}-${i}`} className="timeline-item">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[var(--ink)]">
                      {ed.degree?.trim() || "Studies"}
                      {ed.field ? ` · ${ed.field}` : ""}
                    </p>
                    <p className="text-sm text-[var(--muted)]">{ed.institution}</p>
                  </div>
                  <SourceBadge source={ed.source} />
                </div>
                <p className="mt-1 text-xs font-medium text-[var(--accent-ink)]">
                  {formatDateRange(ed.startDate, ed.endDate)}
                </p>
                {(ed.details || ed.gpa || ed.activities) && (
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    {[ed.gpa && `GPA ${ed.gpa}`, ed.activities, ed.details]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
