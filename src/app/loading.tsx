export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 py-10" aria-busy="true" aria-label="Loading">
      <div className="h-4 w-32 animate-pulse rounded bg-[var(--line)]" />
      <div className="h-10 w-2/3 animate-pulse rounded bg-[var(--line)]" />
      <div className="surface h-48 animate-pulse rounded-2xl" />
    </div>
  );
}
