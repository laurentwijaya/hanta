"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function PullNow({ keywords }: { keywords: string[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState(keywords.slice(0, 3));
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function pull() {
    setWorking(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/pull", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ keywords: selected }),
      });
      const result = (await response.json()) as { ok?: boolean; newCount?: number; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "Job pull failed.");
      setMessage(`${result.newCount ?? 0} new jobs added.`);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Job pull failed.");
    } finally {
      setWorking(false);
    }
  }

  if (keywords.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-5">
        <p>Add target titles to your profile before pulling jobs.</p>
        <a href="/profile" className="mt-3 inline-block font-semibold text-primary underline">Edit profile</a>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <fieldset>
        <legend className="font-semibold">Search terms <span className="font-normal text-muted-foreground">Choose up to 3</span></legend>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
          {keywords.map((keyword) => {
            const checked = selected.includes(keyword);
            return (
              <label key={keyword} className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && selected.length >= 3}
                  onChange={(event) => setSelected((current) => event.target.checked
                    ? [...current, keyword]
                    : current.filter((value) => value !== keyword))}
                />
                {keyword}
              </label>
            );
          })}
        </div>
      </fieldset>
      <button
        type="button"
        disabled={working || selected.length === 0}
        onClick={() => void pull()}
        className="mt-4 rounded-md bg-primary px-4 py-2 font-semibold text-on-primary disabled:opacity-60"
      >
        {working ? "Pulling jobs…" : "Pull now"}
      </button>
      {message && <p className="mt-3 text-sm text-accent" role="status" aria-live="polite">{message}</p>}
      {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
    </div>
  );
}
