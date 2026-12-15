import { getDB } from "@/lib/db";
import { recomputePrescores } from "@/lib/jobsQuery";
import { getProfile, getProfileRevision, htmlToText } from "@/lib/profile";
import { fetchJobDetail, normalizeJob, searchJobs, type NormalizedJob } from "@/lib/mcf";

export type PullResult = { ok: boolean; newCount: number; error?: string };
export type PullHistoryRow = { id: number; started_at: string; ok: boolean; keywords: string[]; new_count: number; error: string | null };

function readSetting(key: string): string | null {
  const row = getDB().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function writeSetting(key: string, value: string): void {
  getDB().prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

export function getPullKeywords(): string[] {
  const stored = readSetting("pull_keywords");
  if (stored) {
    try {
      const keywords: unknown = JSON.parse(stored);
      if (Array.isArray(keywords) && keywords.every((item) => typeof item === "string")) return keywords;
    } catch {
      // Re-seed invalid local settings from the profile.
    }
  }

  const keywords = getProfile()?.preferences.targetTitles ?? [];
  writeSetting("pull_keywords", JSON.stringify(keywords));
  return keywords;
}

export function getRecentPulls(limit = 10): PullHistoryRow[] {
  const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
  const rows = getDB().prepare("SELECT id, started_at, ok, keywords_json, new_count, error FROM pulls ORDER BY id DESC LIMIT ?")
    .all(safeLimit) as Array<{ id: number; started_at: string; ok: number; keywords_json: string; new_count: number; error: string | null }>;
  return rows.map((row) => {
    let keywords: string[] = [];
    try {
      const parsed: unknown = JSON.parse(row.keywords_json);
      if (Array.isArray(parsed)) keywords = parsed.filter((item): item is string => typeof item === "string");
    } catch {
      keywords = [];
    }
    return { id: row.id, started_at: row.started_at, ok: row.ok === 1, keywords, new_count: row.new_count, error: row.error };
  });
}

function getDaysWindow(): number {
  const value = Number(readSetting("days_window") ?? 7);
  return Number.isInteger(value) && value > 0 ? value : 7;
}

function prescore(profileSkills: string[], jobSkills: string[]): number {
  const profileSet = new Set(profileSkills.map((skill) => skill.trim().toLowerCase()).filter(Boolean));
  const jobSet = new Set(jobSkills.map((skill) => skill.trim().toLowerCase()).filter(Boolean));
  const matches = [...jobSet].filter((skill) => profileSet.has(skill)).length;
  return Math.round((100 * matches) / Math.max(1, jobSet.size));
}

function upsertJob(job: NormalizedJob, skills: string[], profileSkills: string[], now: string): boolean {
  const db = getDB();
  const exists = db.prepare("SELECT 1 FROM jobs WHERE uuid = ?").get(job.uuid);
  db.prepare(`
    INSERT INTO jobs (
      uuid, title, company, salary_min, salary_max, salary_type, district, employment_types, position_level,
      categories, skills_json, description_html, posted_at, expires_at, url, first_seen_at, last_seen_at, prescore
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uuid) DO UPDATE SET
      title = excluded.title,
      company = excluded.company,
      salary_min = excluded.salary_min,
      salary_max = excluded.salary_max,
      salary_type = excluded.salary_type,
      district = excluded.district,
      employment_types = excluded.employment_types,
      position_level = excluded.position_level,
      categories = excluded.categories,
      skills_json = excluded.skills_json,
      description_html = CASE WHEN jobs.description_complete = 1 THEN jobs.description_html ELSE COALESCE(excluded.description_html, jobs.description_html) END,
      posted_at = excluded.posted_at,
      expires_at = excluded.expires_at,
      url = excluded.url,
      last_seen_at = excluded.last_seen_at,
      prescore = excluded.prescore
  `).run(
    job.uuid,
    job.title,
    job.company,
    job.salary_min,
    job.salary_max,
    job.salary_type,
    job.district,
    JSON.stringify(job.employment_types),
    job.position_level,
    JSON.stringify(job.categories),
    JSON.stringify(skills),
    job.description_html,
    job.posted_at,
    job.expires_at,
    job.url,
    now,
    now,
    prescore(profileSkills, skills),
  );
  return !exists;
}

export async function runPull(keywords: string[]): Promise<PullResult> {
  const selected = [...new Set(keywords.map((keyword) => keyword.trim()).filter(Boolean))];
  if (selected.length < 1 || selected.length > 3) throw new Error("Select between one and three pull keywords.");

  const db = getDB();
  const startedAt = new Date().toISOString();
  const profile = getProfile();
  const profileRevision = getProfileRevision();
  const profileSkills = profile?.skills ?? [];
  const employmentTypes = profile?.preferences.employmentTypes ?? [];
  const cutoff = Date.now() - getDaysWindow() * 24 * 60 * 60 * 1000;
  let newCount = 0;
  const errors: string[] = [];

  for (const keyword of selected) {
    try {
      const results = await searchJobs(keyword, 0, employmentTypes);
      for (const raw of results) {
        const job = normalizeJob(raw);
        const postedAt = job.posted_at ? Date.parse(job.posted_at) : Number.NaN;
        if (!job.uuid || !Number.isFinite(postedAt) || postedAt < cutoff) continue;
        if (upsertJob(job, job.skills, profileSkills, startedAt)) newCount += 1;
      }
    } catch (error) {
      errors.push(`${keyword}: ${error instanceof Error ? error.message : "MCF request failed."}`);
    }
  }

  if (getProfileRevision() !== profileRevision) {
    const currentProfile = getProfile();
    if (currentProfile) recomputePrescores(currentProfile);
  }

  const error = errors.length > 0 ? errors.join("; ") : undefined;
  db.prepare("INSERT INTO pulls (started_at, ok, keywords_json, new_count, error) VALUES (?, ?, ?, ?, ?)")
    .run(startedAt, error ? 0 : 1, JSON.stringify(selected), newCount, error ?? null);
  return { ok: !error, newCount, ...(error ? { error } : {}) };
}

export async function ensureJobDescription(uuid: string): Promise<string> {
  const db = getDB();
  const row = db.prepare("SELECT description_html, description_complete FROM jobs WHERE uuid = ?").get(uuid) as { description_html: string | null; description_complete: number } | undefined;
  if (!row) throw new Error("Job not found.");
  if (row.description_complete === 1 && row.description_html && htmlToText(row.description_html)) return row.description_html;

  const detail = await fetchJobDetail(uuid);
  const description = detail.description?.trim();
  if (!description || !htmlToText(description)) throw new Error("The job description is unavailable from MCF.");
  db.prepare("UPDATE jobs SET description_html = ?, description_complete = 1 WHERE uuid = ?").run(description, uuid);
  return description;
}
