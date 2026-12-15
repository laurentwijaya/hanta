"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function AnalyzeButton({ uuid, analysisExists }: { uuid: string; analysisExists: boolean }) {
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function analyze() {
    setWorking(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(uuid)}/analyze`, { method: "POST" });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Analysis failed. Try again.");
      setMessage("Analysis complete.");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Analysis failed. Try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      <button type="button" disabled={working} onClick={() => void analyze()} aria-busy={working} className="rounded-md bg-primary px-4 py-2 font-semibold text-on-primary disabled:opacity-60">
        {working ? "Analyzing…" : analysisExists ? "Reanalyze" : "Save & analyze"}
      </button>
      {working && <p className="mt-2 text-sm text-muted-foreground" role="status" aria-live="polite">Analyzing saved profile evidence against the full job description…</p>}
      {message && <p className="mt-2 text-sm text-accent" role="status" aria-live="polite">{message}</p>}
      {error && <p className="mt-2 text-sm text-destructive" role="alert">Analysis failed — {error}</p>}
    </div>
  );
}
