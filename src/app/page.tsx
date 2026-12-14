export default function Home() {
  return (
    <main className="mx-auto min-h-screen max-w-5xl px-6 py-16">
      <p className="text-sm font-semibold uppercase tracking-wide text-primary">Hanta</p>
      <h1 className="mt-3 text-4xl font-bold">Your job hunt, with evidence.</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
        Start by building a profile, then pull Singapore job postings and review how your experience matches.
      </p>
      <nav aria-label="Main navigation" className="mt-8 flex gap-4">
        <a className="rounded-md bg-primary px-4 py-2 font-semibold text-on-primary" href="/profile">
          Build profile
        </a>
        <a className="rounded-md border border-border bg-card px-4 py-2 font-semibold" href="/jobs">
          Browse jobs
        </a>
      </nav>
    </main>
  );
}
