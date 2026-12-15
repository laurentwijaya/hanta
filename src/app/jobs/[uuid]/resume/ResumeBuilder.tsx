"use client";

import { useEffect, useRef, useState } from "react";
import type { Profile } from "@/lib/profileSchema";
import type { ResumeDoc, ResumePageFit } from "@/lib/resume";

export default function ResumeBuilder({ uuid, targetTitle, profile }: { uuid: string; targetTitle: string; profile: Profile }) {
  const [resume, setResume] = useState<ResumeDoc | null>(null);
  const [pageFit, setPageFit] = useState<ResumePageFit | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);

  async function build() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(uuid)}/resume`, { method: "POST" });
      const result = (await response.json()) as { resume?: ResumeDoc; pageFit?: ResumePageFit; error?: string };
      if (!response.ok || !result.resume || !result.pageFit) throw new Error(result.error ?? "Could not build the tailored resume.");
      setResume(result.resume);
      setPageFit(result.pageFit);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not build the tailored resume.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void build();
  }, []);

  const evidence = new Map([
    ...profile.experiences.flatMap((experience) => experience.bullets),
    ...profile.projects.flatMap((project) => project.bullets),
  ].map((bullet) => [bullet.id, bullet.text]));

  return (
    <main className="resume-page-shell mx-auto max-w-4xl px-6 py-10">
      <div className="resume-toolbar mb-6 flex flex-wrap items-center justify-between gap-4">
        <a className="font-semibold text-primary underline" href={`/jobs/${encodeURIComponent(uuid)}`}>← Job details</a>
        <div className="flex gap-3">
          {resume && <button type="button" onClick={() => window.print()} className="rounded-md bg-primary px-4 py-2 font-semibold text-on-primary">Print / Save as PDF</button>}
          {error && <button type="button" onClick={() => void build()} disabled={loading} className="rounded-md border border-border px-4 py-2 font-semibold disabled:opacity-60">Retry</button>}
        </div>
      </div>

      {loading && <p className="mb-4 text-muted-foreground" role="status" aria-live="polite">Building an evidence-based resume…</p>}
      {error && <p className="resume-warnings mb-4 rounded-md border border-destructive p-3 text-destructive" role="alert">{error}</p>}
      {pageFit?.overTwoPages && <p className="resume-warnings mb-4 rounded-md bg-muted p-3" role="note">This draft is estimated to exceed two pages. Trim it manually before printing.</p>}
      {pageFit?.thinLastPage && <p className="resume-warnings mb-4 rounded-md bg-muted p-3" role="note">The last page may be sparse; consider adding a relevant project bullet.</p>}

      {resume && (
        <article className="resume-paper rounded-xl border border-border bg-card p-8 text-card-foreground">
          <header className="border-b border-border pb-5 text-center">
            <h1 className="text-3xl font-bold">{profile.name}</h1>
            <p className="mt-2 text-sm">{[profile.email, profile.phone, ...profile.links].filter(Boolean).join(" · ")}</p>
            <p className="resume-screen-only mt-3 font-semibold">Tailored for {targetTitle}</p>
          </header>

          {resume.summary.text && (
            <section className="resume-section mt-5">
              <h2 className="border-b border-border pb-1 text-lg font-semibold">Summary</h2>
              <p className="mt-2 leading-relaxed">{resume.summary.text}</p>
              <ul className="resume-source mt-2 space-y-1 text-xs text-muted-foreground" aria-label="Summary source evidence">
                {resume.summary.sourceIds.map((id) => <li key={id}>Source: {evidence.get(id) ?? "Source no longer available."}</li>)}
              </ul>
            </section>
          )}

          {resume.skills.length > 0 && (
            <section className="resume-section mt-5">
              <h2 className="border-b border-border pb-1 text-lg font-semibold">Core Skills</h2>
              <p className="mt-2">{resume.skills.join(" · ")}</p>
            </section>
          )}

          {resume.experience.length > 0 && (
            <section className="resume-section mt-5">
              <h2 className="border-b border-border pb-1 text-lg font-semibold">Experience</h2>
              <div className="mt-3 space-y-4">
                {resume.experience.map((item) => (
                  <section key={`${item.company}-${item.role}`} className="resume-section">
                    <div className="flex flex-wrap justify-between gap-2 font-semibold"><h3>{item.role} · {item.company}</h3><span>{item.dates}</span></div>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {item.bullets.map((bullet) => (
                        <li key={bullet.sourceId}>
                          {bullet.text}
                          <details className="resume-source mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">Review source</summary><p>{evidence.get(bullet.sourceId) ?? "Source no longer available."}</p></details>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </section>
          )}

          {resume.projects.length > 0 && (
            <section className="resume-section mt-5">
              <h2 className="border-b border-border pb-1 text-lg font-semibold">Projects</h2>
              <div className="mt-3 space-y-4">
                {resume.projects.map((project) => (
                  <section key={project.name} className="resume-section">
                    <h3 className="font-semibold">{project.name}</h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {project.bullets.map((bullet) => (
                        <li key={bullet.sourceId}>
                          {bullet.text}
                          <details className="resume-source mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">Review source</summary><p>{evidence.get(bullet.sourceId) ?? "Source no longer available."}</p></details>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </section>
          )}

          {resume.education.length > 0 && (
            <section className="resume-section mt-5">
              <h2 className="border-b border-border pb-1 text-lg font-semibold">Education</h2>
              <ul className="mt-2 space-y-2">
                {resume.education.map((item) => <li key={item.id}><strong>{item.credential}</strong>, {item.school} · {item.year}</li>)}
              </ul>
            </section>
          )}
        </article>
      )}
    </main>
  );
}
