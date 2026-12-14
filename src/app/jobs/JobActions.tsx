"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { JobStatus } from "@/lib/jobsQuery";

export default function JobActions({ uuid, initialStatus }: { uuid: string; initialStatus: JobStatus }) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function update(nextStatus: "saved" | "dismissed") {
    setWorking(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(uuid)}/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update job status.");
      setStatus(nextStatus);
      setMessage(nextStatus === "saved" ? "Job saved." : "Job dismissed.");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update job status.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-3">
        <button type="button" aria-pressed={status === "saved"} disabled={working} onClick={() => void update("saved")} className="rounded-md bg-primary px-4 py-2 font-semibold text-on-primary disabled:opacity-60">
          {status === "saved" ? "Saved" : "Save job"}
        </button>
        <button type="button" aria-pressed={status === "dismissed"} disabled={working} onClick={() => void update("dismissed")} className="rounded-md border border-border px-4 py-2 font-semibold disabled:opacity-60">
          {status === "dismissed" ? "Dismissed" : "Dismiss"}
        </button>
      </div>
      {message && <p className="mt-3 text-sm text-accent" role="status" aria-live="polite">{message}</p>}
      {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
    </div>
  );
}
