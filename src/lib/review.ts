import { z } from "zod";
import { funnel } from "@/lib/applications";
import { skillDemand, type SkillDemandRow } from "@/lib/aggregate";
import { getDB } from "@/lib/db";
import { callLLM } from "@/lib/llm";
import { getProfile } from "@/lib/profile";

const NarrativeSchema = z.object({
  observations: z.array(z.object({ text: z.string().trim().min(1), sourceIds: z.array(z.string()) })),
  suggestedProfileUpdates: z.array(z.object({ text: z.string().trim().min(1), sourceIds: z.array(z.string()) })),
  suggestedLearning: z.array(z.object({ text: z.string().trim().min(1), sourceIds: z.array(z.string()) })),
  caveats: z.array(z.string()),
});

type Narrative = z.infer<typeof NarrativeSchema>;
type MedianDays = { value: number; n: number } | null;

export type ReviewDoc = {
  generatedAt: string;
  metrics: {
    funnel: ReturnType<typeof funnel>;
    skillDemand: { rows: SkillDemandRow[]; n: number };
    medianDaysAppliedToInterview: MedianDays;
  };
  narrative: Narrative | null;
  narrativeUnavailable: string | null;
};

function medianAppliedToInterview(): MedianDays {
  const rows = getDB().prepare(`
    SELECT applied_at, interview_at FROM applications
    WHERE applied_at IS NOT NULL AND interview_at IS NOT NULL
  `).all() as Array<{ applied_at: string; interview_at: string }>;
  const durations = rows.flatMap(({ applied_at, interview_at }) => {
    const applied = Date.parse(`${applied_at.slice(0, 10)}T00:00:00Z`);
    const interview = Date.parse(`${interview_at.slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(applied) || !Number.isFinite(interview) || interview < applied) return [];
    return [Math.round((interview - applied) / 86_400_000)];
  }).sort((a, b) => a - b);
  if (durations.length === 0) return null;
  const middle = Math.floor(durations.length / 2);
  const value = durations.length % 2 === 1 ? durations[middle] : Math.round((durations[middle - 1] + durations[middle]) / 2);
  return { value, n: durations.length };
}

function metricTokens(metrics: ReviewDoc["metrics"]): string[] {
  const tokens = new Set<string>();
  const addNumber = (value: number | null | undefined) => {
    if (value !== null && value !== undefined) tokens.add(String(value));
  };
  const { funnel: data, skillDemand: demand, medianDaysAppliedToInterview: median } = metrics;
  for (const value of [data.saved, data.applied, data.screening, data.interview, data.offer, data.rejected, data.withdrawn]) addNumber(value);
  if (data.responseRate) {
    tokens.add(`${data.responseRate.value}%`);
    addNumber(data.responseRate.n);
  }
  addNumber(demand.n);
  for (const row of demand.rows) {
    tokens.add(row.skill.toLowerCase());
    addNumber(row.mustHaveCount);
    addNumber(row.preferredCount);
    addNumber(row.priority);
  }
  if (median) {
    addNumber(median.value);
    addNumber(median.n);
  }
  return [...tokens].filter((token) => token.length > 0);
}

function citesProvidedMetric(text: string, tokens: string[]): boolean {
  const lower = text.toLowerCase();
  return tokens.some((token) => {
    if (/^\d+(?:\.\d+)?%?$/.test(token)) {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^\\d])${escaped}(?!\\d)`).test(lower);
    }
    return lower.includes(token);
  });
}

function validateNarrative(narrative: Narrative, sourceIds: Set<string>): Narrative {
  const filterSources = (items: Narrative["observations"]) => items.flatMap((item) => {
    const valid = [...new Set(item.sourceIds.filter((id) => sourceIds.has(id)))];
    if (item.sourceIds.length > 0 && valid.length === 0) return [];
    return [{ ...item, sourceIds: valid }];
  });
  return {
    observations: filterSources(narrative.observations),
    suggestedProfileUpdates: filterSources(narrative.suggestedProfileUpdates),
    suggestedLearning: filterSources(narrative.suggestedLearning),
    caveats: narrative.caveats,
  };
}

export async function buildReview(): Promise<ReviewDoc> {
  const metrics = { funnel: funnel(), skillDemand: skillDemand(), medianDaysAppliedToInterview: medianAppliedToInterview() };
  const profile = getProfile();
  const evidence = [
    ...(profile?.experiences.flatMap((experience) => experience.bullets.map((bullet) => ({
      sourceId: bullet.id, context: experience.role, text: bullet.text,
    }))) ?? []),
    ...(profile?.projects.flatMap((project) => project.bullets.map((bullet) => ({
      sourceId: bullet.id, context: project.name, text: bullet.text,
    }))) ?? []),
  ];
  const base = {
    generatedAt: new Date().toISOString(),
    metrics,
    narrative: null as Narrative | null,
    narrativeUnavailable: null as string | null,
  };

  try {
    const narrative = await callLLM({
      system: [
        "Write a concise review using only the supplied metrics, skills, and evidence bullets.",
        "Do not invent numbers or market-wide claims.",
        "Every observation must cite at least one supplied metric token.",
        "Any profile experience claim must include valid sourceIds from supplied evidence.",
        "If any metric has n below 10, mention the small sample in caveats.",
        "Suggest profile updates only when supplied evidence supports them.",
      ].join(" "),
      user: JSON.stringify({ metrics, profileSkills: profile?.skills ?? [], evidence }),
      schema: NarrativeSchema,
      maxTokens: 2048,
    });
    const tokens = metricTokens(metrics);
    if (narrative.observations.some((observation) => !citesProvidedMetric(observation.text, tokens))) {
      return { ...base, narrativeUnavailable: "narrative unavailable (validation failed)" };
    }
    const sourceIds = new Set(evidence.map((item) => item.sourceId));
    return { ...base, narrative: validateNarrative(narrative, sourceIds) };
  } catch {
    return { ...base, narrativeUnavailable: "narrative unavailable" };
  }
}
