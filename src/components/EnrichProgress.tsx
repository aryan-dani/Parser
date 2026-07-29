export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-lg bg-[color-mix(in_srgb,var(--line)_85%,white)] ${className}`}
      aria-hidden
    />
  );
}

export function EnrichProgress({
  steps,
}: {
  steps: { id: string; label: string; status: "pending" | "running" | "done" | "error" | "skip" }[];
}) {
  return (
    <div className="space-y-3 rounded-xl border border-[var(--line)] bg-white/70 p-4" role="status" aria-live="polite">
      <p className="text-sm font-semibold text-[var(--ink)]">Enriching profile</p>
      <ul className="space-y-2.5">
        {steps.map((s) => (
          <li key={s.id} className="flex items-center gap-3 text-sm">
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold ${
                s.status === "done"
                  ? "bg-emerald-100 text-emerald-800"
                  : s.status === "running"
                    ? "bg-[var(--accent-soft)] text-[var(--accent-ink)]"
                    : s.status === "error"
                      ? "bg-red-100 text-red-700"
                      : s.status === "skip"
                        ? "bg-stone-100 text-stone-400"
                        : "bg-[var(--line)] text-[var(--muted)]"
              }`}
            >
              {s.status === "done"
                ? "✓"
                : s.status === "error"
                  ? "!"
                  : s.status === "running"
                    ? "…"
                    : s.status === "skip"
                      ? "–"
                      : "○"}
            </span>
            <span
              className={
                s.status === "running"
                  ? "font-medium text-[var(--ink)]"
                  : s.status === "error"
                    ? "text-[var(--danger)]"
                    : "text-[var(--muted)]"
              }
            >
              {s.label}
              {s.status === "running" ? " — fetching…" : ""}
              {s.status === "done" ? " — done" : ""}
              {s.status === "error" ? " — failed" : ""}
              {s.status === "skip" ? " — skipped" : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
