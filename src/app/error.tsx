"use client";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-lg py-20 text-center">
      <h2 className="font-display text-2xl tracking-tight">Something went wrong</h2>
      <p className="mt-3 text-sm text-[var(--muted)]">{error.message || "Unexpected error"}</p>
      <button type="button" className="btn btn-primary mt-6" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
