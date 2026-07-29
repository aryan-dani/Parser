"use client";

import Link from "next/link";

const STEPS = [
  { href: "/", label: "Upload", n: 1 },
  { href: "/confirm", label: "Confirm", n: 2 },
  { href: "/results", label: "Results", n: 3 },
] as const;

export function StepIndicator({ current }: { current: 1 | 2 | 3 }) {
  return (
    <nav aria-label="Progress" className="mx-auto mb-8 max-w-6xl">
      <ol className="flex items-center gap-0 sm:gap-1">
        {STEPS.map((step, i) => {
          const done = step.n < current;
          const active = step.n === current;
          return (
            <li key={step.n} className="flex flex-1 items-center">
              <Link
                href={done || active ? step.href : "#"}
                aria-current={active ? "step" : undefined}
                className={`group flex w-full items-center gap-2 rounded-lg px-2 py-2 sm:px-3 ${
                  active
                    ? "bg-white/80 text-[var(--ink)] shadow-sm ring-1 ring-[var(--line)]"
                    : done
                      ? "text-[var(--accent-ink)] hover:bg-white/50"
                      : "pointer-events-none text-[var(--muted)] opacity-55"
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-bold ${
                    active
                      ? "bg-[var(--accent)] text-white"
                      : done
                        ? "bg-[var(--accent-soft)] text-[var(--accent-ink)]"
                        : "bg-[var(--line)] text-[var(--muted)]"
                  }`}
                >
                  {done ? "✓" : step.n}
                </span>
                <span className="hidden text-sm font-semibold sm:inline">{step.label}</span>
              </Link>
              {i < STEPS.length - 1 && (
                <span
                  className={`mx-1 hidden h-px w-6 shrink-0 sm:block ${
                    done ? "bg-[var(--accent)]" : "bg-[var(--line)]"
                  }`}
                  aria-hidden
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
