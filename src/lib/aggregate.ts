import { getDB } from "@/lib/db";
import { getProfile } from "@/lib/profile";

export type SkillDemandRow = {
  skill: string;
  mustHaveCount: number;
  preferredCount: number;
  priority: number;
  gapForUser: boolean;
};

type Requirement = { text?: unknown; quote?: unknown; category?: unknown };

function parseArray(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseRequirements(value: string): Requirement[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed as Requirement[] : [];
  } catch {
    return [];
  }
}

function includesSkill(text: string, skill: string): boolean {
  const escaped = skill.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return escaped.length > 0 && new RegExp(`(^|[^a-z0-9])${escaped}(?![a-z0-9])`, "i").test(text);
}

export function skillDemand(): { rows: SkillDemandRow[]; n: number } {
  const rows = getDB().prepare(`
    SELECT jobs.skills_json, analyses.requirements_json
    FROM analyses
    JOIN jobs ON jobs.uuid = analyses.job_uuid
    WHERE jobs.status = 'saved'
  `).all() as Array<{ skills_json: string | null; requirements_json: string }>;
  const demand = new Map<string, { mustHaveCount: number; preferredCount: number }>();

  for (const row of rows) {
    const skills = [...new Set(parseArray(row.skills_json))];
    const mustHave = new Set<string>();
    const preferred = new Set<string>();
    for (const requirement of parseRequirements(row.requirements_json)) {
      if (requirement.category !== "must_have" && requirement.category !== "preferred") continue;
      const description = `${String(requirement.text ?? "")} ${String(requirement.quote ?? "")}`;
      const target = requirement.category === "must_have" ? mustHave : preferred;
      for (const skill of skills) {
        if (includesSkill(description, skill)) target.add(skill);
      }
    }
    for (const skill of mustHave) {
      const counts = demand.get(skill) ?? { mustHaveCount: 0, preferredCount: 0 };
      counts.mustHaveCount += 1;
      demand.set(skill, counts);
    }
    for (const skill of preferred) {
      const counts = demand.get(skill) ?? { mustHaveCount: 0, preferredCount: 0 };
      counts.preferredCount += 1;
      demand.set(skill, counts);
    }
  }

  const profileSkills = new Set((getProfile()?.skills ?? []).map((skill) => skill.trim().toLowerCase()));
  const result = [...demand].map(([skill, counts]) => ({
    skill,
    ...counts,
    priority: 3 * counts.mustHaveCount + counts.preferredCount,
    gapForUser: !profileSkills.has(skill.trim().toLowerCase()),
  })).sort((a, b) => b.priority - a.priority || a.skill.localeCompare(b.skill)).slice(0, 10);

  return { rows: result, n: rows.length };
}
