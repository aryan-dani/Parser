"use client";

import { useState } from "react";

export function Collapsible({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="rounded-2xl border border-[var(--line)] bg-white/60">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-[var(--muted)]">{open ? "Hide" : "Show"}</span>
      </button>
      {open && <div className="border-t border-[var(--line)] px-4 py-4">{children}</div>}
    </div>
  );
}
