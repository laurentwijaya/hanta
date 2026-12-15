import { getDB } from "@/lib/db";
import type { Profile } from "@/lib/profileSchema";

export type JobStatus = "new" | "saved" | "dismissed";
export type JobSort = "prescore" | "posted_at";

export type JobRow = {
  uuid: string;
  title: string;
  company: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_type: string | null;
  district: string | null;
  employment_types: string[];
  position_level: string | null;
  categories: string[];
  skills: string[];
  description_html: string | null;
  posted_at: string | null;
  expires_at: string | null;
  url: string | null;
  first_seen_at: string;
  last_seen_at: string;
  status: JobStatus;
  prescore: number | null;
};

export type JobDetail = JobRow;

type StoredJob = Omit<JobRow, "employment_types" | "categories" | "skills"> & {
  employment_types: string | null;
  categories: string | null;
  skills_json: string | null;
};

function parseStringArray(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function fromStoredJob(job: StoredJob): JobRow {
  const { skills_json: skillsJson, ...stored } = job;
  return {
    ...stored,
    employment_types: parseStringArray(job.employment_types),
    categories: parseStringArray(job.categories),
    skills: parseStringArray(skillsJson),
  };
}

export function listJobs({
  status,
  sortBy = "prescore",
  limit = 100,
  offset = 0,
}: { status?: JobStatus; sortBy?: JobSort; limit?: number; offset?: number }): JobRow[] {
  const orderBy = sortBy === "posted_at" ? "posted_at DESC, prescore DESC" : "prescore DESC, posted_at DESC";
  const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
  const safeOffset = Math.max(0, Math.trunc(offset));
  const query = `SELECT * FROM jobs ${status ? "WHERE status = ?" : ""} ORDER BY ${orderBy} LIMIT ? OFFSET ?`;
  const rows = (status
    ? getDB().prepare(query).all(status, safeLimit, safeOffset)
    : getDB().prepare(query).all(safeLimit, safeOffset)) as StoredJob[];
  return rows.map(fromStoredJob);
}

export function countJobs({ status }: { status?: JobStatus } = {}): number {
  const row = (status
    ? getDB().prepare("SELECT COUNT(*) AS count FROM jobs WHERE status = ?").get(status)
    : getDB().prepare("SELECT COUNT(*) AS count FROM jobs").get()) as { count: number };
  return row.count;
}

export function getJob(uuid: string): JobDetail | null {
  const row = getDB().prepare("SELECT * FROM jobs WHERE uuid = ?").get(uuid) as StoredJob | undefined;
  return row ? fromStoredJob(row) : null;
}

export function setJobStatus(uuid: string, status: Exclude<JobStatus, "new">): void {
  const result = getDB().prepare("UPDATE jobs SET status = ? WHERE uuid = ?").run(status, uuid);
  if (result.changes === 0) throw new Error("Job not found.");
}

function calculatePrescore(profileSkills: string[], jobSkills: string[]): number {
  const profileSet = new Set(profileSkills.map((skill) => skill.trim().toLowerCase()).filter(Boolean));
  const jobSet = new Set(jobSkills.map((skill) => skill.trim().toLowerCase()).filter(Boolean));
  const matches = [...jobSet].filter((skill) => profileSet.has(skill)).length;
  return Math.round((100 * matches) / Math.max(1, jobSet.size));
}

export function recomputePrescores(profile: Profile): void {
  const db = getDB();
  const jobs = db.prepare("SELECT uuid, skills_json FROM jobs").all() as Array<{ uuid: string; skills_json: string | null }>;
  const update = db.prepare("UPDATE jobs SET prescore = ? WHERE uuid = ?");
  for (const job of jobs) {
    update.run(calculatePrescore(profile.skills, parseStringArray(job.skills_json)), job.uuid);
  }
}
