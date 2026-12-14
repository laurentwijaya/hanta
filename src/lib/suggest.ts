import { z } from "zod";
import { getDB } from "@/lib/db";
import { getProfile } from "@/lib/profile";
import { callLLM } from "@/lib/llm";
import { getPullKeywords } from "@/lib/pull";

const SuggestionResponseSchema = z.object({
  suggestions: z.array(z.object({
    value: z.string().trim().min(1),
    rationale: z.string().trim().min(1),
    sourceIds: z.array(z.string()).min(1),
  })),
});

export type Suggestion = {
  id: number;
  kind: "adjacent_role";
  value: string;
  rationale: string;
  sourceIds: string[];
  status: "pending" | "accepted" | "dismissed";
  created_at: string;
};

type StoredSuggestion = Omit<Suggestion, "sourceIds"> & { rationale: string };

function parseRationale(value: string): { text: string; sourceIds: string[] } {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed === "object" && parsed !== null && "text" in parsed && typeof parsed.text === "string") {
      const sourceIds = "sourceIds" in parsed && Array.isArray(parsed.sourceIds)
        ? parsed.sourceIds.filter((item): item is string => typeof item === "string")
        : [];
      return { text: parsed.text, sourceIds };
    }
  } catch {
    // Older/demo rows may store rationale as plain text.
  }
  return { text: value, sourceIds: [] };
}

export function getSuggestions(): Suggestion[] {
  const rows = getDB().prepare("SELECT id, kind, value, rationale, status, created_at FROM suggestions ORDER BY id DESC")
    .all() as StoredSuggestion[];
  return rows.map((row) => {
    const rationale = parseRationale(row.rationale);
    return { ...row, rationale: rationale.text, sourceIds: rationale.sourceIds };
  });
}

export async function suggestAdjacentRoles(): Promise<Suggestion[]> {
  const profile = getProfile();
  if (!profile) throw new Error("Create a profile before generating role suggestions.");

  const evidence = [
    ...profile.experiences.flatMap((experience) => experience.bullets.map((bullet) => ({
      sourceId: bullet.id, context: experience.role, text: bullet.text,
    }))),
    ...profile.projects.flatMap((project) => project.bullets.map((bullet) => ({
      sourceId: bullet.id, context: project.name, text: bullet.text,
    }))),
  ];
  const recentJobs = getDB().prepare("SELECT title FROM jobs WHERE title != '' ORDER BY posted_at DESC LIMIT 30")
    .all() as Array<{ title: string }>;
  const response = await callLLM({
    system: [
      "Suggest adjacent job titles the user may want to consider.",
      "Use only the supplied skills, evidence bullets, current target titles, and pulled job titles.",
      "Treat job titles as context, not market-wide evidence.",
      "Every rationale must cite one or more supplied evidence sourceIds. Omit a suggestion if no source bullet supports it.",
      "Return one JSON object with a suggestions array of value, rationale, and sourceIds.",
    ].join(" "),
    user: JSON.stringify({
      profileSkills: profile.skills,
      evidence,
      targetTitles: profile.preferences.targetTitles,
      recentJobTitles: recentJobs.map((job) => job.title),
    }),
    schema: SuggestionResponseSchema,
    maxTokens: 2048,
  });

  const validIds = new Set(evidence.map((item) => item.sourceId));
  const suggestions = response.suggestions.map((suggestion) => ({
    ...suggestion,
    sourceIds: [...new Set(suggestion.sourceIds.filter((sourceId) => validIds.has(sourceId)))],
  })).filter((suggestion) => suggestion.sourceIds.length > 0).slice(0, 5);
  const db = getDB();
  const insert = db.prepare("INSERT INTO suggestions (kind, value, rationale, status, created_at) VALUES ('adjacent_role', ?, ?, 'pending', ?)");
  const now = new Date().toISOString();
  const createSuggestions = db.transaction(() => {
    for (const suggestion of suggestions) {
      insert.run(suggestion.value, JSON.stringify({ text: suggestion.rationale, sourceIds: suggestion.sourceIds }), now);
    }
  });
  createSuggestions();
  return getSuggestions().filter((suggestion) => suggestion.created_at === now).slice(0, suggestions.length);
}

export function actOnSuggestion(id: number, status: "accepted" | "dismissed"): Suggestion {
  const db = getDB();
  const act = db.transaction(() => {
    const row = db.prepare("SELECT id, kind, value, rationale, status, created_at FROM suggestions WHERE id = ?")
      .get(id) as StoredSuggestion | undefined;
    if (!row) throw new Error("Suggestion not found.");
    if (row.status !== "pending") throw new Error("Suggestion is no longer pending.");

    if (status === "accepted") {
      const keywords = getPullKeywords();
      if (!keywords.some((keyword) => keyword.toLowerCase() === row.value.toLowerCase())) {
        db.prepare("INSERT INTO settings (key, value) VALUES ('pull_keywords', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
          .run(JSON.stringify([...keywords, row.value]));
      }
    }
    db.prepare("UPDATE suggestions SET status = ? WHERE id = ?").run(status, id);
    const rationale = parseRationale(row.rationale);
    return { ...row, status, rationale: rationale.text, sourceIds: rationale.sourceIds };
  });
  return act();
}
