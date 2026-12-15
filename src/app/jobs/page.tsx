import PullNow from "@/app/jobs/PullNow";
import { getProfile } from "@/lib/profile";
import { getPullKeywords } from "@/lib/pull";
import { countJobs, listJobs, type JobStatus } from "@/lib/jobsQuery";

type SearchParams = { status?: string | string[]; sortBy?: string | string[]; page?: string | string[] };

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function money(value: number): string {
  return new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD", maximumFractionDigits: 0 }).format(value);
}

function salaryLabel(job: ReturnType<typeof listJobs>[number]): string {
  if (job.salary_min == null && job.salary_max == null) return "Salary not listed";
  const range = job.salary_min != null && job.salary_max != null
    ? `${money(job.salary_min)}–${money(job.salary_max)}`
    : money(job.salary_min ?? job.salary_max ?? 0);
  return job.salary_type ? `${range} / ${job.salary_type}` : range;
}

export default async function JobsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const rawStatus = first(params.status);
  const status: JobStatus | undefined = rawStatus === "new" || rawStatus === "saved" || rawStatus === "dismissed"
    ? rawStatus
    : undefined;
  const sortBy = first(params.sortBy) === "posted_at" ? "posted_at" : "prescore";
  const pageSize = 100;
  const requestedPage = Number(first(params.page));
  const total = countJobs({ status });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1, totalPages);
  const jobs = listJobs({ status, sortBy, limit: pageSize, offset: (page - 1) * pageSize });
  const pageHref = (target: number) => {
    const query = new URLSearchParams();
    if (status) query.set("status", status);
    query.set("sortBy", sortBy);
    if (target > 1) query.set("page", String(target));
    return `/jobs?${query.toString()}`;
  };
  const profile = getProfile();
  const profileSkills = new Set((profile?.skills ?? []).map((skill) => skill.trim().toLowerCase()));
  const keywords = getPullKeywords();
  const statusTabs: Array<{ label: string; value?: JobStatus }> = [
    { label: "All" },
    { label: "New", value: "new" },
    { label: "Saved", value: "saved" },
    { label: "Dismissed", value: "dismissed" },
  ];

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <a className="text-sm font-semibold text-primary underline" href="/">← Overview</a>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Jobs</h1>
          <p className="mt-2 text-muted-foreground">Review postings and see which profile skills overlap.</p>
        </div>
        <p className="text-sm text-muted-foreground">{jobs.length} of {total} jobs shown</p>
      </div>

      <div className="mt-6">
        <PullNow keywords={keywords} />
      </div>

      <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <nav aria-label="Filter jobs by status" className="flex flex-wrap gap-2">
          {statusTabs.map((tab) => {
            const active = status === tab.value;
            const query = new URLSearchParams();
            if (tab.value) query.set("status", tab.value);
            query.set("sortBy", sortBy);
            return (
              <a
                key={tab.label}
                href={`/jobs?${query.toString()}`}
                aria-current={active ? "page" : undefined}
                className={`rounded-md px-3 py-2 text-sm font-semibold ${active ? "bg-primary text-on-primary" : "border border-border bg-card"}`}
              >
                {tab.label}
              </a>
            );
          })}
        </nav>
        <form action="/jobs" method="get" className="flex items-end gap-2">
          {status && <input type="hidden" name="status" value={status} />}
          <label className="grid gap-1 text-sm font-medium" htmlFor="sortBy">Sort jobs
            <select id="sortBy" name="sortBy" defaultValue={sortBy} className="rounded-md border border-border bg-card px-3 py-2">
              <option value="prescore">Skill overlap</option>
              <option value="posted_at">Newest</option>
            </select>
          </label>
          <button type="submit" className="rounded-md border border-border bg-card px-3 py-2 font-semibold">Apply</button>
        </form>
      </div>

      {jobs.length === 0 ? (
        <section className="mt-6 rounded-xl border border-border bg-card p-8">
          <h2 className="text-xl font-semibold">No jobs in this view</h2>
          <p className="mt-2 text-muted-foreground">Pull recent postings or change the status filter.</p>
        </section>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          {jobs.map((job) => {
            const postingSkills = [...new Set(job.skills.map((skill) => skill.trim().toLowerCase()).filter(Boolean))];
            const matchedCount = postingSkills.filter((skill) => profileSkills.has(skill)).length;
            return (
              <article key={job.uuid} className="rounded-xl border border-border bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold leading-snug">
                      <a className="underline decoration-border underline-offset-4 hover:decoration-primary" href={`/jobs/${encodeURIComponent(job.uuid)}`}>
                        {job.title || "Untitled job"}
                      </a>
                    </h2>
                    <p className="mt-1 text-muted-foreground">{job.company ?? "Company not listed"}</p>
                  </div>
                  <span className="rounded-full bg-muted px-3 py-1 text-sm font-semibold capitalize">{job.status}</span>
                </div>
                <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                  <div><dt className="font-semibold">Salary</dt><dd>{salaryLabel(job)}</dd></div>
                  <div><dt className="font-semibold">Location</dt><dd>{job.district ?? "District not listed"}</dd></div>
                  <div><dt className="font-semibold">Employment</dt><dd>{job.employment_types.join(", ") || "Not listed"}</dd></div>
                  <div><dt className="font-semibold">Posted</dt><dd>{job.posted_at ?? "Date not listed"}</dd></div>
                </dl>
                <p className="mt-4 rounded-md bg-muted px-3 py-2 text-sm">
                  {profile
                    ? <>Skill overlap: <strong>{job.prescore ?? 0}%</strong> ({matchedCount} of {postingSkills.length} listed skills)</>
                    : <a className="font-semibold text-primary underline" href="/profile">Create a profile to see skill overlap</a>}
                </p>
                {postingSkills.length > 0 && (
                  <ul aria-label="Job skills" className="mt-3 flex flex-wrap gap-2">
                    {job.skills.map((skill) => {
                      const matched = profileSkills.has(skill.trim().toLowerCase());
                      return <li key={`${job.uuid}-${skill}`} className={`rounded-full border px-2.5 py-1 text-xs ${matched ? "border-accent text-accent" : "border-border text-muted-foreground"}`}>{skill}</li>;
                    })}
                  </ul>
                )}
              </article>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <nav aria-label="Job pages" className="mt-6 flex flex-wrap items-center justify-between gap-3">
          {page > 1
            ? <a className="rounded-md border border-border bg-card px-4 py-2 font-semibold" href={pageHref(page - 1)}>Previous page</a>
            : <span aria-disabled="true" className="rounded-md border border-border px-4 py-2 text-muted-foreground">Previous page</span>}
          <span className="text-sm text-muted-foreground">Page {page} of {totalPages}</span>
          {page < totalPages
            ? <a className="rounded-md border border-border bg-card px-4 py-2 font-semibold" href={pageHref(page + 1)}>Next page</a>
            : <span aria-disabled="true" className="rounded-md border border-border px-4 py-2 text-muted-foreground">Next page</span>}
        </nav>
      )}
    </main>
  );
}
