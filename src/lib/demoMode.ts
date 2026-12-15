import { createHash } from "node:crypto";
import { ProfileSchema } from "@/lib/profileSchema";
import { getDB } from "@/lib/db";
import { recomputePrescores } from "@/lib/jobsQuery";
import demoJobsFixture from "../../fixtures/demo-jobs.json";
import demoProfileFixture from "../../fixtures/demo-profile.json";

type DemoJob = {
  uuid: string;
  title: string;
  company: string;
  salary_min: number;
  salary_max: number;
  salary_type: string;
  district: string;
  employment_types: string[];
  position_level: string;
  categories: string[];
  skills: string[];
  description_html: string;
  posted_at: string;
  expires_at: string;
  url: string;
};

const demoJobs = demoJobsFixture as DemoJob[];
const acceptedSuggestions = [
  { value: "Analytics Engineer", rationale: "Your SQL and Airflow pipeline work may transfer to analytics engineering.", sourceIds: ["experience-pipelines"] },
  { value: "ML Platform Engineer", rationale: "Your model evaluation and Airflow project experience may transfer.", sourceIds: ["experience-models", "project-forecast"] },
];
const pendingSuggestion = {
  value: "Data Product Engineer",
  rationale: "Your reporting automation could be useful in data product work.",
  sourceIds: ["experience-reporting"],
};

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function setting(key: string): string | null {
  const row = getDB().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function setSetting(key: string, value: string): void {
  getDB().prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

function parseList<T>(key: string, guard: (value: unknown) => value is T): T[] {
  const value = setting(key);
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(guard) : [];
  } catch {
    return [];
  }
}

function countRows(table: "profile" | "jobs" | "applications" | "analyses" | "suggestions" | "pulls"): number {
  return (getDB().prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;
}

function hasExistingData(): boolean {
  if ((["profile", "jobs", "applications", "analyses", "suggestions", "pulls"] as const).some((table) => countRows(table) > 0)) {
    return true;
  }
  const settings = getDB().prepare("SELECT key, value FROM settings").all() as Array<{ key: string; value: string }>;
  return settings.some(({ key, value }) => {
    if (key !== "pull_keywords") return true;
    try {
      const keywords: unknown = JSON.parse(value);
      return !Array.isArray(keywords) || keywords.length > 0;
    } catch {
      return true;
    }
  });
}

function clearAllData(): void {
  const db = getDB();
  db.transaction(() => {
    db.exec("DELETE FROM applications; DELETE FROM analyses; DELETE FROM suggestions; DELETE FROM pulls; DELETE FROM jobs; DELETE FROM profile; DELETE FROM settings;");
  })();
}

export function isDemoMode(): boolean {
  return setting("demo_mode") === "1";
}

export async function seedDemo(options: { force?: boolean } = {}): Promise<{ jobs: number; backupPath?: string }> {
  const db = getDB();
  let backupPath: string | undefined;
  if (hasExistingData()) {
    if (!options.force) throw new Error("Refusing to seed over existing local data; use --force to back it up and replace it.");
    backupPath = `data/hanta-before-demo-${Date.now()}.db`;
    await db.backup(backupPath);
    clearAllData();
  }

  const profile = ProfileSchema.parse(demoProfileFixture);
  const now = new Date().toISOString();
  const demoPullKeywords = [...profile.preferences.targetTitles, ...acceptedSuggestions.map((item) => item.value)];
  const demoKeywords = [...demoPullKeywords, pendingSuggestion.value];
  const requirements = [
    { text: "Python and SQL", category: "must_have", quote: "Build pipelines in Python and SQL." },
    { text: "Airflow", category: "preferred", quote: "Maintain Airflow jobs" },
    { text: "Work with product teams", category: "responsibility", quote: "work with product teams" },
  ];
  const matches = [
    { label: "supported", evidenceId: "experience-pipelines" },
    { label: "transferable", evidenceId: "experience-reporting" },
    { label: "supported", evidenceId: "experience-pipelines" },
  ];

  let pullId = 0;
  const suggestionIds: number[] = [];
  const seed = db.transaction(() => {
    db.prepare("INSERT INTO profile (id, json) VALUES (1, ?)").run(JSON.stringify(profile));
    const insertJob = db.prepare(`
      INSERT INTO jobs (
        uuid, title, company, salary_min, salary_max, salary_type, district, employment_types, position_level,
        categories, skills_json, description_html, description_complete, posted_at, expires_at, url, first_seen_at, last_seen_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
    `);
    for (const job of demoJobs) {
      insertJob.run(
        job.uuid, job.title, job.company, job.salary_min, job.salary_max, job.salary_type, job.district,
        JSON.stringify(job.employment_types), job.position_level, JSON.stringify(job.categories), JSON.stringify(job.skills),
        job.description_html, job.posted_at, job.expires_at, job.url, now, now, job.uuid === "demo-job-01" ? "saved" : "new",
      );
    }
    recomputePrescores(profile);

    db.prepare(`
      INSERT INTO analyses (job_uuid, requirements_json, match_json, score, summary, model, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run("demo-job-01", JSON.stringify(requirements), JSON.stringify(matches), 90,
      JSON.stringify({ text: "Data analyst with production pipeline experience.", sourceIds: ["experience-pipelines"] }), "demo", now);

    const applications = [
      ["demo-job-01", "interview", "2026-11-18", "2026-11-28", "Prepare a pipeline walkthrough."],
      ["demo-job-02", "applied", "2026-12-02", null, "Applied through the company site."],
      ["demo-job-03", "screening", "2026-11-26", null, "Recruiter screening scheduled."],
      ["demo-job-04", "offer", "2026-11-01", "2026-11-12", "Offer received; considering role scope."],
      ["demo-job-05", "rejected", "2026-10-25", null, "Role was not a match."],
      ["demo-job-06", "withdrawn", "2026-10-20", null, "Withdrew after learning more."],
    ] as const;
    const insertApplication = db.prepare(`
      INSERT INTO applications (job_uuid, stage, applied_at, interview_at, updated_at, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const [uuid, stage, appliedAt, interviewAt, notes] of applications) {
      insertApplication.run(uuid, stage, appliedAt, interviewAt, now, notes);
      db.prepare("UPDATE jobs SET status = 'saved' WHERE uuid = ?").run(uuid);
    }

    const insertSuggestion = db.prepare("INSERT INTO suggestions (kind, value, rationale, status, created_at) VALUES ('adjacent_role', ?, ?, ?, ?)");
    for (const suggestion of acceptedSuggestions) {
      const result = insertSuggestion.run(suggestion.value, JSON.stringify({ text: suggestion.rationale, sourceIds: suggestion.sourceIds }), "accepted", now);
      suggestionIds.push(Number(result.lastInsertRowid));
    }
    const pending = insertSuggestion.run(pendingSuggestion.value, JSON.stringify({ text: pendingSuggestion.rationale, sourceIds: pendingSuggestion.sourceIds }), "pending", now);
    suggestionIds.push(Number(pending.lastInsertRowid));

    const pull = db.prepare("INSERT INTO pulls (started_at, ok, keywords_json, new_count, error) VALUES (?, 1, ?, ?, NULL)")
      .run(now, JSON.stringify(profile.preferences.targetTitles), demoJobs.length);
    pullId = Number(pull.lastInsertRowid);
    setSetting("pull_keywords", JSON.stringify(demoPullKeywords));
    setSetting("demo_mode", "1");
    setSetting("demo_profile_hash", hash(JSON.stringify(profile)));
    setSetting("demo_seed_keywords", JSON.stringify(demoKeywords));
    setSetting("demo_suggestion_ids", JSON.stringify(suggestionIds));
    setSetting("demo_pull_ids", JSON.stringify([pullId]));
  });
  seed();
  return { jobs: demoJobs.length, ...(backupPath ? { backupPath } : {}) };
}

export function clearDemo(): { jobsRemoved: number; profileRemoved: boolean } {
  if (!isDemoMode()) throw new Error("Demo mode is not active.");
  const db = getDB();
  const demoJobIds = demoJobs.map((job) => job.uuid);
  const demoSuggestionIds = parseList("demo_suggestion_ids", (item): item is number => Number.isInteger(item));
  const demoPullIds = parseList("demo_pull_ids", (item): item is number => Number.isInteger(item));
  const demoKeywords = parseList("demo_seed_keywords", (item): item is string => typeof item === "string");
  const storedProfile = db.prepare("SELECT json FROM profile WHERE id = 1").get() as { json: string } | undefined;
  const seededProfileHash = setting("demo_profile_hash");
  const profileRemoved = Boolean(storedProfile && seededProfileHash && hash(storedProfile.json) === seededProfileHash);
  const placeholders = demoJobIds.map(() => "?").join(", ");
  const remove = db.transaction(() => {
    db.prepare(`DELETE FROM applications WHERE job_uuid IN (${placeholders})`).run(...demoJobIds);
    db.prepare(`DELETE FROM analyses WHERE job_uuid IN (${placeholders})`).run(...demoJobIds);
    db.prepare(`DELETE FROM jobs WHERE uuid IN (${placeholders})`).run(...demoJobIds);
    if (demoSuggestionIds.length > 0) db.prepare(`DELETE FROM suggestions WHERE id IN (${demoSuggestionIds.map(() => "?").join(",")})`).run(...demoSuggestionIds);
    if (demoPullIds.length > 0) db.prepare(`DELETE FROM pulls WHERE id IN (${demoPullIds.map(() => "?").join(",")})`).run(...demoPullIds);
    if (profileRemoved) db.prepare("DELETE FROM profile WHERE id = 1").run();

    const currentKeywords = setting("pull_keywords");
    if (profileRemoved && currentKeywords) {
      const values = JSON.parse(currentKeywords) as string[];
      const demoKeywordSet = new Set(demoKeywords.map((keyword) => keyword.toLowerCase()));
      const remaining = values.filter((keyword) => !demoKeywordSet.has(keyword.toLowerCase()));
      if (remaining.length === 0) db.prepare("DELETE FROM settings WHERE key = 'pull_keywords'").run();
      else setSetting("pull_keywords", JSON.stringify(remaining));
    }
    db.prepare(`DELETE FROM settings WHERE key IN (
      'demo_mode', 'demo_profile_hash', 'demo_seed_keywords', 'demo_suggestion_ids', 'demo_pull_ids'
    )`).run();
  });
  remove();
  return { jobsRemoved: demoJobIds.length, profileRemoved };
}
