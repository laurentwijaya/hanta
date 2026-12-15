import { skillDemand } from "@/lib/aggregate";
import SuggestionsPanel from "@/app/insights/SuggestionsPanel";
import { getProfile } from "@/lib/profile";
import { getSuggestions } from "@/lib/suggest";
import { isSmallSample } from "@/lib/applications";

export const dynamic = "force-dynamic";

export default function InsightsPage() {
  const { rows, n } = skillDemand();
  const profile = getProfile();
  const evidence = Object.fromEntries([
    ...(profile?.experiences.flatMap((experience) => experience.bullets) ?? []),
    ...(profile?.projects.flatMap((project) => project.bullets) ?? []),
  ].map((bullet) => [bullet.id, bullet.text]));
  const suggestions = getSuggestions();

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <a className="text-sm font-semibold text-primary underline" href="/">← Overview</a>
      <h1 className="mt-4 text-3xl font-bold">Insights</h1>
      <p className="mt-2 text-muted-foreground">Skill demand across the jobs you chose to analyze.</p>

      {n === 0 ? (
        <section className="mt-8 rounded-xl border border-border bg-card p-8">
          <h2 className="text-xl font-semibold">No analyzed jobs yet</h2>
          <p className="mt-2 text-muted-foreground">Save and analyze jobs to see which skills appear in their requirements.</p>
          <a className="mt-4 inline-block rounded-md bg-primary px-4 py-2 font-semibold text-on-primary" href="/jobs">Review jobs</a>
        </section>
      ) : (
        <section className="mt-8 rounded-xl border border-border bg-card p-6">
          <h2 className="text-xl font-semibold">Based on {n} analyzed {n === 1 ? "job" : "jobs"}</h2>
          {isSmallSample(n) && <p className="mt-3 rounded-md bg-muted p-3" role="note">Too few for trends: this is an early sample, not a market-wide signal.</p>}
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left">
              <caption className="sr-only">Most frequent must-have and preferred skills from analyzed jobs</caption>
              <thead>
                <tr className="border-b border-border text-sm">
                  <th className="p-3">Skill</th>
                  <th className="p-3">Must-have jobs</th>
                  <th className="p-3">Preferred jobs</th>
                  <th className="p-3">Priority</th>
                  <th className="p-3">Your profile</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.skill} className="border-b border-border">
                    <th scope="row" className="p-3 font-semibold">{row.skill}</th>
                    <td className="p-3">{row.mustHaveCount}</td>
                    <td className="p-3">{row.preferredCount}</td>
                    <td className="p-3">{row.priority}</td>
                    <td className={`p-3 font-semibold ${row.gapForUser ? "text-destructive" : "text-accent"}`}>
                      {row.gapForUser ? "Gap for you" : "You have it"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-5 text-sm text-muted-foreground">This is a personal sample of jobs you analyzed, not a market-wide skills ranking.</p>
        </section>
      )}
      <SuggestionsPanel initialSuggestions={suggestions} evidence={evidence} />
    </main>
  );
}
