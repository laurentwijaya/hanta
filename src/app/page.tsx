import { getOverviewCounts, funnel, isSmallSample, nextAction } from "@/lib/applications";
import { getProfile } from "@/lib/profile";
import { getRecentPulls } from "@/lib/pull";

export const dynamic = "force-dynamic";

export default function Home() {
  const profile = getProfile();
  const counts = getOverviewCounts();
  const applicationFunnel = funnel();
  const pulls = getRecentPulls(10);
  const action = nextAction({
    hasProfile: profile !== null,
    jobs: counts.jobs,
    saved: applicationFunnel.saved,
    savedUnanalyzed: counts.savedUnanalyzed,
  });
  const actionHref = action === "Create your profile"
    ? "/profile"
    : action === "Pull jobs"
      ? "/jobs"
      : action === "Review new jobs"
        ? "/jobs?status=new"
        : action === "Analyze saved jobs"
          ? "/jobs?status=saved"
          : "/review";
  const stages = [
    ["Saved", applicationFunnel.saved],
    ["Applications", applicationFunnel.applied],
    ["Screening", applicationFunnel.screening],
    ["Interview", applicationFunnel.interview],
    ["Offers", applicationFunnel.offer],
    ["Rejected", applicationFunnel.rejected],
    ["Withdrawn", applicationFunnel.withdrawn],
  ] as const;

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">Hanta</p>
          <h1 className="mt-2 text-3xl font-bold">Your job hunt, with evidence.</h1>
          <p className="mt-2 text-muted-foreground">A local assistant for Singapore jobs, grounded in your profile.</p>
        </div>
        <nav aria-label="Main navigation" className="flex flex-wrap gap-3">
          <a className="rounded-md border border-border bg-card px-4 py-2 font-semibold" href="/profile">Profile</a>
          <a className="rounded-md border border-border bg-card px-4 py-2 font-semibold" href="/jobs">Jobs</a>
          <a className="rounded-md border border-border bg-card px-4 py-2 font-semibold" href="/insights">Insights</a>
          <a className="rounded-md border border-border bg-card px-4 py-2 font-semibold" href="/review">Review</a>
        </nav>
      </header>

      <section className="mt-8 rounded-xl border border-border bg-card p-6" aria-labelledby="next-action-heading">
        <h2 id="next-action-heading" className="text-lg font-semibold">Your next step</h2>
        <p className="mt-2 text-xl">{action}</p>
        <a className="mt-4 inline-block rounded-md bg-primary px-4 py-2 font-semibold text-on-primary" href={actionHref}>Continue</a>
      </section>

      <section className="mt-8" aria-labelledby="funnel-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="funnel-heading" className="text-xl font-semibold">Application funnel</h2>
          <p className="text-sm text-muted-foreground">{counts.jobs} pulled jobs</p>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {stages.map(([label, count]) => (
            <div key={label} className="rounded-lg border border-border bg-card p-4">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-2xl font-bold">{count}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-muted-foreground">
          Interview/rejection rate: {applicationFunnel.responseRate ? `${applicationFunnel.responseRate.value}% (n=${applicationFunnel.responseRate.n})` : "Not available yet"}.
        </p>
        {applicationFunnel.responseRate && isSmallSample(applicationFunnel.responseRate.n) && (
          <p className="mt-2 text-sm text-muted-foreground" role="note">Too few for trends: the response rate uses only {applicationFunnel.responseRate.n} applications.</p>
        )}
      </section>

      <details className="mt-8 rounded-xl border border-border bg-card p-5">
        <summary className="cursor-pointer font-semibold">Recent pulls (last {pulls.length})</summary>
        {pulls.length === 0 ? (
          <p className="mt-3 text-muted-foreground">No pulls yet. <a className="font-semibold text-primary underline" href="/jobs">Pull jobs</a>.</p>
        ) : (
          <ol className="mt-4 space-y-3">
            {pulls.map((pull) => (
              <li key={pull.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-3 text-sm">
                <span>{pull.keywords.join(", ")} — {pull.new_count} new jobs</span>
                <time dateTime={pull.started_at}>{pull.started_at}</time>
                <span className={pull.ok ? "text-accent" : "text-destructive"}>{pull.ok ? "Complete" : pull.error ?? "Failed"}</span>
              </li>
            ))}
          </ol>
        )}
      </details>
    </main>
  );
}
