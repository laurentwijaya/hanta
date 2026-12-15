"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-bold">Something went wrong</h1>
      <p className="mt-2 text-muted-foreground">Your local data is unchanged. Try loading this page again.</p>
      <button type="button" onClick={reset} className="mt-5 rounded-md bg-primary px-4 py-2 font-semibold text-on-primary">Try again</button>
    </main>
  );
}
