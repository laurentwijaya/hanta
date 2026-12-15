import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";
import { funnel, isSmallSample, setStage } from "../src/lib/applications";

function addJob(uuid: string, status = "saved") {
  getDB().prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at, status) VALUES (?, ?, ?, ?, ?)")
    .run(uuid, uuid, "2026-12-14", "2026-12-14", status);
}

function addApplication(uuid: string, stage: string) {
  getDB().prepare("INSERT INTO applications (job_uuid, stage, updated_at, notes) VALUES (?, ?, ?, '')")
    .run(uuid, stage, "2026-12-14T00:00:00Z");
}

describe("application tracking", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-applications-"));
    process.chdir(testDir);
  });

  afterEach(() => {
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("counts current stages and reports response rate with its sample size", () => {
    for (const id of ["applied", "screening", "interview", "offer", "rejected", "withdrawn"]) addJob(id);
    addJob("saved-only");
    addApplication("applied", "applied");
    addApplication("screening", "screening");
    addApplication("interview", "interview");
    addApplication("offer", "offer");
    addApplication("rejected", "rejected");
    addApplication("withdrawn", "withdrawn");

    expect(funnel()).toEqual({
      saved: 7,
      applied: 6,
      screening: 1,
      interview: 1,
      offer: 1,
      rejected: 1,
      withdrawn: 1,
      responseRate: { value: 33, n: 6 },
    });
  });

  it("returns a null response rate when there are no applications", () => {
    expect(funnel().responseRate).toBeNull();
  });

  it("flags rates with fewer than ten observations as too small for trends", () => {
    expect(isSmallSample(2)).toBe(true);
    expect(isSmallSample(9)).toBe(true);
    expect(isSmallSample(10)).toBe(false);
  });

  it("tracks stage progression and preserves applied date and notes", () => {
    addJob("job-1", "new");
    setStage("job-1", "applied", { appliedAt: "2026-12-01", notes: "Sent recruiter a note." });
    setStage("job-1", "screening");

    expect(getDB().prepare("SELECT stage, applied_at, notes FROM applications WHERE job_uuid = 'job-1'").get())
      .toEqual({ stage: "screening", applied_at: "2026-12-01", notes: "Sent recruiter a note." });
    expect(getDB().prepare("SELECT status FROM jobs WHERE uuid = 'job-1'").get()).toEqual({ status: "saved" });
  });

  it("keeps the first interview date when an application advances to offer", () => {
    addJob("job-2");
    setStage("job-2", "applied", { appliedAt: "2026-12-01" });
    setStage("job-2", "interview");
    const interviewAt = (getDB().prepare("SELECT interview_at FROM applications WHERE job_uuid = 'job-2'").get() as { interview_at: string }).interview_at;
    setStage("job-2", "offer");

    expect(getDB().prepare("SELECT interview_at FROM applications WHERE job_uuid = 'job-2'").get()).toEqual({ interview_at: interviewAt });
  });

  it("rejects backward and terminal stage transitions", () => {
    addJob("job-1");
    addApplication("job-1", "interview");
    expect(() => setStage("job-1", "screening")).toThrow();
    setStage("job-1", "rejected");
    expect(() => setStage("job-1", "offer")).toThrow();
  });
});
