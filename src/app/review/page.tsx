import { buildReview } from "@/lib/review";
import { getProfile } from "@/lib/profile";
import { isSmallSample } from "@/lib/applications";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const review = await buildReview();
  const profile = getProfile();
  const evidence = Object.fromEntries([
    ...(profile?.experiences.flatMap((experience) => experience.bullets) ?? []),
    ...(profile?.projects.flatMap((project) => project.bullets) ?? []),
  ].map((bullet) => [bullet.id, bullet.text]));
  const metrics = review.metrics;
  const stages = [
    ["Saved", metrics.funnel.saved],
    ["Applications", metrics.funnel.applied],
    ["Screening", metrics.funnel.screening],
    ["Interview", metrics.funnel.interview],
    ["Offers", metrics.funnel.offer],
    ["Rejected", metrics.funnel.rejected],
    ["Withdrawn", metrics.funnel.withdrawn],
  ] as const;

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <a className="text-sm font-semibold text-primary underline" href="/">← Overview</a>
      <h1 className="mt-4 text-3xl font-bold">Your job-hunt review</h1>

      <section className="mt-6" aria-labelledby="review-metrics-heading">
        <h2 id="review-metrics-heading" className="text-xl font-semibold">Your numbers</h2>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {stages.map(([label, count]) => (
            <div key={label} className="rounded-lg border border-border bg-card p-4">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-2xl font-bold">{count}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <p className="rounded-lg border border-border bg-card p-4">
            Interview/rejection rate: <strong>{metrics.funnel.responseRate ? `${metrics.funnel.responseRate.value}%` : "Not available"}</strong>
            {metrics.funnel.responseRate && <span> (n={metrics.funnel.responseRate.n})</span>}
            {metrics.funnel.responseRate && isSmallSample(metrics.funnel.responseRate.n) && <span className="mt-2 block text-sm text-muted-foreground">Too few for trends.</span>}
          </p>
          <p className="rounded-lg border border-border bg-card p-4">
            Median time to interview: <strong>{metrics.medianDaysAppliedToInterview ? `${metrics.medianDaysAppliedToInterview.value} days` : "Not available"}</strong>
            {metrics.medianDaysAppliedToInterview && <span> (n={metrics.medianDaysAppliedToInterview.n})</span>}
            {metrics.medianDaysAppliedToInterview && isSmallSample(metrics.medianDaysAppliedToInterview.n) && <span className="mt-2 block text-sm text-muted-foreground">Too few for trends.</span>}
          </p>
        </div>
        <div className="mt-4 rounded-lg border border-border bg-card p-4">
          <h3 className="font-semibold">Skill demand</h3>
          <p className="mt-1 text-sm text-muted-foreground">Based on {metrics.skillDemand.n} analyzed jobs.</p>
          {isSmallSample(metrics.skillDemand.n) && <p className="mt-2 text-sm" role="note">Too few for trends: this is an early personal sample.</p>}
          {metrics.skillDemand.rows.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {metrics.skillDemand.rows.map((row) => <li key={row.skill} className="rounded-full bg-muted px-3 py-1 text-sm">{row.skill}: {row.mustHaveCount} must-have, {row.preferredCount} preferred</li>)}
            </ul>
          )}
        </div>
      </section>

      <section className="mt-8 rounded-xl border border-border bg-card p-6" aria-labelledby="review-narrative-heading">
        <h2 id="review-narrative-heading" className="text-xl font-semibold">Review notes</h2>
        {review.narrativeUnavailable ? (
          <p className="mt-3 rounded-md bg-muted p-3" role="status">{review.narrativeUnavailable}</p>
        ) : review.narrative ? (
          <div className="mt-4 space-y-5">
            {review.narrative.observations.length > 0 && <NarrativeList title="Observations" items={review.narrative.observations} evidence={evidence} />}
            {review.narrative.suggestedProfileUpdates.length > 0 && <NarrativeList title="Profile updates to consider" items={review.narrative.suggestedProfileUpdates} evidence={evidence} />}
            {review.narrative.suggestedLearning.length > 0 && <NarrativeList title="Learning ideas" items={review.narrative.suggestedLearning} evidence={evidence} />}
            {review.narrative.caveats.length > 0 && <div><h3 className="font-semibold">Caveats</h3><ul className="mt-2 list-disc space-y-1 pl-5">{review.narrative.caveats.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
          </div>
        ) : <p className="mt-3 text-muted-foreground">No review notes yet.</p>}
      </section>

      <p className="mt-5 text-sm text-muted-foreground">Generated {new Date(review.generatedAt).toLocaleString()} — on demand; nothing is scheduled.</p>
    </main>
  );
}

function NarrativeList({
  title,
  items,
  evidence,
}: {
  title: string;
  items: Array<{ text: string; sourceIds: string[] }>;
  evidence: Record<string, string>;
}) {
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-2 list-disc space-y-2 pl-5">
        {items.map((item, index) => (
          <li key={`${title}-${index}`}>
            {item.text}
            {item.sourceIds.length > 0 && <ul className="mt-1 list-[circle] space-y-1 pl-5 text-sm text-muted-foreground">{item.sourceIds.map((id) => <li key={id}>{evidence[id] ?? "Source no longer available."}</li>)}</ul>}
          </li>
        ))}
      </ul>
    </div>
  );
}
