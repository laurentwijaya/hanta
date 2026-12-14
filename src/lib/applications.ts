import { getDB } from "@/lib/db";

export type ApplicationStage = "applied" | "screening" | "interview" | "offer" | "rejected" | "withdrawn";

export type Application = {
  job_uuid: string;
  stage: ApplicationStage;
  applied_at: string | null;
  interview_at: string | null;
  updated_at: string;
  notes: string;
};

export function isSmallSample(n: number): boolean {
  return n < 10;
}

const stageOrder: ApplicationStage[] = ["applied", "screening", "interview", "offer"];
const terminalStages = new Set<ApplicationStage>(["rejected", "withdrawn"]);

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function getApplication(uuid: string): Application | null {
  return (getDB().prepare("SELECT job_uuid, stage, applied_at, interview_at, updated_at, notes FROM applications WHERE job_uuid = ?")
    .get(uuid) as Application | undefined) ?? null;
}

export function setStage(
  uuid: string,
  stage: ApplicationStage,
  details: { appliedAt?: string; notes?: string } = {},
): Application {
  if (details.appliedAt !== undefined && !validDate(details.appliedAt)) throw new Error("Applied date must be a valid YYYY-MM-DD date.");
  const db = getDB();
  return db.transaction(() => {
    if (!db.prepare("SELECT 1 FROM jobs WHERE uuid = ?").get(uuid)) throw new Error("Job not found.");
    const existing = getApplication(uuid);
    if (!existing && stage !== "applied") throw new Error("Applications must start at applied.");
    if (existing && terminalStages.has(existing.stage) && stage !== existing.stage) throw new Error("Rejected and withdrawn stages are terminal.");
    if (existing && !terminalStages.has(existing.stage) && !terminalStages.has(stage)) {
      const currentIndex = stageOrder.indexOf(existing.stage);
      const nextIndex = stageOrder.indexOf(stage);
      if (nextIndex < currentIndex) throw new Error("Application stages cannot move backward.");
    }

    const now = new Date().toISOString();
    const appliedAt = details.appliedAt ?? existing?.applied_at ?? (stage === "applied" ? now.slice(0, 10) : null);
    const interviewAt = existing?.interview_at ?? (stage === "interview" ? now.slice(0, 10) : null);
    const notes = details.notes ?? existing?.notes ?? "";
    db.prepare(`
      INSERT INTO applications (job_uuid, stage, applied_at, interview_at, updated_at, notes)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(job_uuid) DO UPDATE SET
        stage = excluded.stage,
        applied_at = excluded.applied_at,
        interview_at = COALESCE(applications.interview_at, excluded.interview_at),
        updated_at = excluded.updated_at,
        notes = excluded.notes
    `).run(uuid, stage, appliedAt, interviewAt, now, notes);
    db.prepare("UPDATE jobs SET status = 'saved' WHERE uuid = ?").run(uuid);
    return getApplication(uuid)!;
  })();
}

export function funnel() {
  const db = getDB();
  const saved = (db.prepare("SELECT COUNT(*) AS count FROM jobs WHERE status = 'saved'").get() as { count: number }).count;
  const counts = db.prepare("SELECT stage, COUNT(*) AS count FROM applications GROUP BY stage").all() as Array<{ stage: ApplicationStage; count: number }>;
  const byStage = new Map(counts.map(({ stage, count }) => [stage, count]));
  const applied = counts.reduce((sum, item) => sum + item.count, 0);
  const interview = byStage.get("interview") ?? 0;
  const rejected = byStage.get("rejected") ?? 0;
  return {
    saved,
    applied,
    screening: byStage.get("screening") ?? 0,
    interview,
    offer: byStage.get("offer") ?? 0,
    rejected,
    withdrawn: byStage.get("withdrawn") ?? 0,
    responseRate: applied === 0 ? null : { value: Math.round((100 * (interview + rejected)) / applied), n: applied },
  };
}

export function nextAction(state: { hasProfile: boolean; jobs: number; saved: number; savedUnanalyzed: number }): string {
  if (!state.hasProfile) return "Create your profile";
  if (state.jobs === 0) return "Pull jobs";
  if (state.saved === 0) return "Review new jobs";
  if (state.savedUnanalyzed > 0) return "Analyze saved jobs";
  return "Check weekly review";
}

export function getOverviewCounts() {
  const db = getDB();
  const jobs = (db.prepare("SELECT COUNT(*) AS count FROM jobs").get() as { count: number }).count;
  const savedUnanalyzed = (db.prepare(`
    SELECT COUNT(*) AS count FROM jobs
    WHERE status = 'saved' AND NOT EXISTS (SELECT 1 FROM analyses WHERE analyses.job_uuid = jobs.uuid)
  `).get() as { count: number }).count;
  return { jobs, savedUnanalyzed };
}
