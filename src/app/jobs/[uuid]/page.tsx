import { notFound } from "next/navigation";
import AnalyzeButton from "@/app/jobs/AnalyzeButton";
import ApplicationTracker from "@/app/jobs/ApplicationTracker";
import JobActions from "@/app/jobs/JobActions";
import { getJob } from "@/lib/jobsQuery";
import { getAnalysis, getScoreBreakdown } from "@/lib/analyze";
import { getApplication } from "@/lib/applications";
import { getProfile, htmlToText } from "@/lib/profile";
import { ensureJobDescription } from "@/lib/pull";
import { resumeLinkAttributes } from "@/lib/resumeLink";

function money(value: number): string {
  return new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD", maximumFractionDigits: 0 }).format(value);
}

export default async function JobDetailPage({ params }: { params: Promise<{ uuid: string }> }) {
  const { uuid } = await params;
  const job = getJob(uuid);
  if (!job) notFound();
  const analysis = getAnalysis(uuid);
  const application = getApplication(uuid);
  const profile = getProfile();

  let description = "";
  let descriptionError = "";
  try {
    description = htmlToText(await ensureJobDescription(uuid));
  } catch (error) {
    descriptionError = error instanceof Error ? error.message : "Full description unavailable.";
  }

  const profileSkills = new Set((profile?.skills ?? []).map((skill) => skill.trim().toLowerCase()));
  const evidence = new Map([
    ...(profile?.experiences.flatMap((experience) => experience.bullets) ?? []),
    ...(profile?.projects.flatMap((project) => project.bullets) ?? []),
  ].map((bullet) => [bullet.id, bullet.text]));
  const salary = job.salary_min == null && job.salary_max == null
    ? "Salary not listed"
    : `${job.salary_min == null ? "" : money(job.salary_min)}${job.salary_min != null && job.salary_max != null ? "–" : ""}${job.salary_max == null ? "" : money(job.salary_max)}${job.salary_type ? ` / ${job.salary_type}` : ""}`;

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <a className="text-sm font-semibold text-primary underline" href="/jobs">← Jobs</a>
      <article className="mt-5 rounded-xl border border-border bg-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">{job.company ?? "Company not listed"}</p>
            <h1 className="mt-2 text-3xl font-bold">{job.title || "Untitled job"}</h1>
          </div>
          <span className="rounded-full bg-muted px-3 py-1 text-sm font-semibold capitalize">{job.status}</span>
        </div>
        <dl className="mt-6 grid gap-4 border-y border-border py-5 sm:grid-cols-2">
          <div><dt className="font-semibold">Salary</dt><dd>{salary}</dd></div>
          <div><dt className="font-semibold">Location</dt><dd>{job.district ?? "District not listed"}</dd></div>
          <div><dt className="font-semibold">Employment</dt><dd>{job.employment_types.join(", ") || "Not listed"}</dd></div>
          <div><dt className="font-semibold">Posted</dt><dd>{job.posted_at ?? "Date not listed"}</dd></div>
          <div><dt className="font-semibold">Expires</dt><dd>{job.expires_at ?? "Date not listed"}</dd></div>
        </dl>

        <section className="mt-6" aria-labelledby="skills-heading">
          <h2 id="skills-heading" className="text-lg font-semibold">Skills listed by MCF</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {job.skills.map((skill) => {
              const matched = profileSkills.has(skill.trim().toLowerCase());
              return <li key={`${job.uuid}-${skill}`} className={`rounded-full border px-3 py-1 text-sm ${matched ? "border-accent text-accent" : "border-border text-muted-foreground"}`}>{skill}</li>;
            })}
            {job.skills.length === 0 && <li className="text-muted-foreground">No skills listed.</li>}
          </ul>
        </section>

        <section className="mt-8" aria-labelledby="description-heading">
          <h2 id="description-heading" className="text-lg font-semibold">Full job description</h2>
          {descriptionError ? (
            <p className="mt-3 rounded-md border border-destructive p-3 text-destructive" role="alert">{descriptionError}</p>
          ) : (
            <p className="mt-3 whitespace-pre-wrap leading-relaxed">{description || "No description text is available."}</p>
          )}
        </section>

        {analysis && (() => {
          const breakdown = getScoreBreakdown(analysis.requirements);
          return (
            <section className="mt-8" aria-labelledby="analysis-heading">
              <h2 id="analysis-heading" className="text-lg font-semibold">Evidence-based fit</h2>
              {analysis.score === null ? (
                <p className="mt-3 rounded-md bg-muted p-3">Not enough weighted requirements to calculate a score.</p>
              ) : (
                <p className="mt-3 rounded-md bg-muted p-3">
                  Match score: <strong>{analysis.score}%</strong> ({breakdown.earned.toFixed(1)} of {breakdown.possible} weighted points)
                </p>
              )}
              {analysis.summary.text && (
                <div className="mt-4">
                  <p>{analysis.summary.text}</p>
                  <ul className="mt-2 space-y-1 text-sm text-muted-foreground" aria-label="Summary evidence">
                    {analysis.summary.sourceIds.map((sourceId) => <li key={sourceId}>{evidence.get(sourceId)}</li>)}
                  </ul>
                </div>
              )}
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <caption className="sr-only">Requirement matches, evidence, and verified job excerpts</caption>
                  <thead><tr className="border-b border-border"><th className="p-2">Requirement</th><th className="p-2">Type</th><th className="p-2">Match</th><th className="p-2">Profile evidence</th><th className="p-2">Job excerpt</th></tr></thead>
                  <tbody>
                    {analysis.requirements.map((requirement, index) => {
                      const source = requirement.evidenceId ? evidence.get(requirement.evidenceId) : undefined;
                      const labelColor = requirement.label === "supported" ? "text-accent" : requirement.label === "transferable" ? "text-secondary" : requirement.label === "gap" ? "text-destructive" : "text-muted-foreground";
                      return (
                        <tr key={`${requirement.category}-${index}`} className="border-b border-border align-top">
                          <td className="p-2 font-medium">{requirement.text}</td>
                          <td className="p-2">{requirement.category.replace("_", " ")}</td>
                          <td className={`p-2 font-semibold capitalize ${labelColor}`}>{requirement.label}</td>
                          <td className="p-2">{source ?? "No profile bullet cited"}</td>
                          <td className="p-2">{requirement.quote ?? "No verified excerpt"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Model: {analysis.model}. Review the cited source text; IDs provide traceability, not proof of a faithful paraphrase.</p>
            </section>
          );
        })()}

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6">
          <div className="flex flex-wrap gap-4">
            <JobActions uuid={job.uuid} initialStatus={job.status} />
            <AnalyzeButton uuid={job.uuid} analysisExists={analysis !== null} />
            <a {...resumeLinkAttributes(job.uuid)} className="rounded-md border border-border px-4 py-2 font-semibold">Tailored resume</a>
          </div>
          {job.url && <a className="font-semibold text-primary underline" href={job.url} target="_blank" rel="noreferrer">Open on MyCareersFuture</a>}
        </div>
      </article>
      <ApplicationTracker uuid={job.uuid} initial={application} />
    </main>
  );
}
