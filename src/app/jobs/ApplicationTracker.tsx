"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Application, ApplicationStage } from "@/lib/applications";

const stageOrder: ApplicationStage[] = ["applied", "screening", "interview", "offer"];

function availableStages(current: Application | null): ApplicationStage[] {
  if (!current) return ["applied"];
  if (current.stage === "rejected" || current.stage === "withdrawn") return [];
  const index = stageOrder.indexOf(current.stage);
  return [...stageOrder.slice(index), "rejected", "withdrawn"];
}

export default function ApplicationTracker({ uuid, initial }: { uuid: string; initial: Application | null }) {
  const router = useRouter();
  const [application, setApplication] = useState(initial);
  const [stage, setStage] = useState<ApplicationStage>(initial?.stage ?? "applied");
  const [appliedAt, setAppliedAt] = useState(initial?.applied_at ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const stages = availableStages(application);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(uuid)}/stage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stage, appliedAt: appliedAt || undefined, notes }),
      });
      const result = (await response.json()) as { application?: Application; error?: string };
      if (!response.ok || !result.application) throw new Error(result.error ?? "Could not update application stage.");
      setApplication(result.application);
      setAppliedAt(result.application.applied_at ?? "");
      setNotes(result.application.notes);
      setMessage("Application updated.");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update application stage.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="mt-8 rounded-xl border border-border bg-card p-5" aria-labelledby="application-heading">
      <h2 id="application-heading" className="text-lg font-semibold">Application tracking</h2>
      {application && <p className="mt-1 text-sm text-muted-foreground">Current stage: <span className="font-semibold capitalize">{application.stage}</span></p>}
      {stages.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">This application is closed at the {application?.stage} stage.</p>
      ) : (
        <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 font-medium" htmlFor="application-stage">Stage
            <select id="application-stage" value={stage} onChange={(event) => setStage(event.target.value as ApplicationStage)} className="rounded-md border border-border bg-card px-3 py-2">
              {stages.map((option) => <option key={option} value={option}>{option[0].toUpperCase() + option.slice(1)}</option>)}
            </select>
          </label>
          <label className="grid gap-1 font-medium" htmlFor="applied-at">Applied date
            <input id="applied-at" type="date" value={appliedAt} onChange={(event) => setAppliedAt(event.target.value)} className="rounded-md border border-border px-3 py-2" />
          </label>
          <label className="grid gap-1 font-medium sm:col-span-2" htmlFor="application-notes">Notes
            <textarea id="application-notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} className="rounded-md border border-border px-3 py-2 font-normal" />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={working} className="rounded-md bg-primary px-4 py-2 font-semibold text-on-primary disabled:opacity-60">
              {working ? "Updating…" : application ? "Update application" : "Mark as applied"}
            </button>
            {message && <p className="mt-2 text-sm text-accent" role="status" aria-live="polite">{message}</p>}
            {error && <p className="mt-2 text-sm text-destructive" role="alert">{error}</p>}
          </div>
        </form>
      )}
    </section>
  );
}
