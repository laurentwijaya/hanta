export default function Loading() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-10" aria-busy="true">
      <p className="text-sm font-semibold text-muted-foreground" role="status">Loading Hanta…</p>
      <div className="mt-5 h-24 animate-pulse rounded-xl bg-muted" aria-hidden="true" />
    </main>
  );
}
