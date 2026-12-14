"use client";

import { useState } from "react";
import type { Suggestion } from "@/lib/suggest";

export default function SuggestionsPanel({
  initialSuggestions,
  evidence,
}: {
  initialSuggestions: Suggestion[];
  evidence: Record<string, string>;
}) {
  const [suggestions, setSuggestions] = useState(initialSuggestions);
  const [generating, setGenerating] = useState(false);
  const [workingId, setWorkingId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function generate() {
    setGenerating(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/suggestions", { method: "POST" });
      const result = (await response.json()) as { suggestions?: Suggestion[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not generate suggestions.");
      const created = result.suggestions ?? [];
      setSuggestions((current) => [...created, ...current]);
      setMessage(`${created.length} role suggestions generated.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not generate suggestions.");
    } finally {
      setGenerating(false);
    }
  }

  async function act(id: number, status: "accepted" | "dismissed") {
    setWorkingId(id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/suggestions", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const result = (await response.json()) as { suggestion?: Suggestion; error?: string };
      if (!response.ok || !result.suggestion) throw new Error(result.error ?? "Could not update suggestion.");
      setSuggestions((current) => current.map((item) => item.id === id ? result.suggestion! : item));
      setMessage(status === "accepted" ? "Role added to your pulls." : "Suggestion dismissed.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update suggestion.");
    } finally {
      setWorkingId(null);
    }
  }

  return (
    <section className="mt-8 rounded-xl border border-border bg-card p-6" aria-labelledby="suggestions-heading">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="suggestions-heading" className="text-xl font-semibold">Roles you might be missing</h2>
          <p className="mt-1 text-sm text-muted-foreground">Hypotheses from your profile and your own pulls, not market claims.</p>
        </div>
        <button type="button" disabled={generating} onClick={() => void generate()} className="rounded-md bg-primary px-4 py-2 font-semibold text-on-primary disabled:opacity-60">
          {generating ? "Generating…" : "Suggest roles"}
        </button>
      </div>
      {generating && <p className="mt-3 text-sm text-muted-foreground" role="status" aria-live="polite">Checking adjacent roles against your profile…</p>}
      {message && <p className="mt-3 text-sm text-accent" role="status" aria-live="polite">{message}</p>}
      {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
      {suggestions.length === 0 ? (
        <p className="mt-5 text-muted-foreground">No role suggestions yet.</p>
      ) : (
        <ul className="mt-5 space-y-4">
          {suggestions.map((suggestion) => (
            <li key={suggestion.id} className="rounded-lg border border-border p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{suggestion.value}</h3>
                  <p className="mt-1 text-muted-foreground">{suggestion.rationale}</p>
                </div>
                <span className="rounded-full bg-muted px-3 py-1 text-sm font-medium capitalize">{suggestion.status}</span>
              </div>
              {suggestion.sourceIds.length > 0 && (
                <div className="mt-3 text-sm">
                  <p className="font-semibold">Profile evidence</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                    {suggestion.sourceIds.map((id) => <li key={id}>{evidence[id] ?? "Source no longer available."}</li>)}
                  </ul>
                </div>
              )}
              {suggestion.status === "pending" && (
                <div className="mt-4 flex gap-3">
                  <button type="button" disabled={workingId === suggestion.id} onClick={() => void act(suggestion.id, "accepted")} className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-on-primary disabled:opacity-60">Accept</button>
                  <button type="button" disabled={workingId === suggestion.id} onClick={() => void act(suggestion.id, "dismissed")} className="rounded-md border border-border px-3 py-2 text-sm font-semibold disabled:opacity-60">Dismiss</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
