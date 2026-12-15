import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";
import { saveProfile } from "../src/lib/profile";
import { countJobs, getJob, listJobs } from "../src/lib/jobsQuery";

const profile = (skills: string[]) => ({
  name: "Alex Tan", email: "", phone: "", links: [], summary: "", skills,
  experiences: [], projects: [], education: [],
  preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
});

function insertJob(uuid: string, values: { status?: string; prescore?: number; postedAt: string; skills: string[] }) {
  getDB().prepare(`
    INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at, status, prescore, posted_at, skills_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(uuid, uuid, values.postedAt, values.postedAt, values.status ?? "new", values.prescore ?? 0, values.postedAt, JSON.stringify(values.skills));
}

describe("jobs queries", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-jobs-"));
    process.chdir(testDir);
  });

  afterEach(() => {
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("sorts by prescore and posted date and filters by status", () => {
    insertJob("older-high", { status: "saved", prescore: 80, postedAt: "2026-12-10", skills: ["sql"] });
    insertJob("newer-high", { prescore: 80, postedAt: "2026-12-14", skills: ["tableau"] });
    insertJob("recent-low", { prescore: 20, postedAt: "2026-12-15", skills: [] });

    expect(listJobs({ sortBy: "prescore", limit: 10 }).map((job) => job.uuid))
      .toEqual(["newer-high", "older-high", "recent-low"]);
    expect(listJobs({ sortBy: "posted_at", limit: 10 }).map((job) => job.uuid))
      .toEqual(["recent-low", "newer-high", "older-high"]);
    expect(listJobs({ status: "saved", sortBy: "prescore", limit: 10 }).map((job) => job.uuid))
      .toEqual(["older-high"]);
  });

  it("counts and paginates jobs without losing the status filter", () => {
    insertJob("a", { status: "saved", prescore: 90, postedAt: "2026-12-14", skills: [] });
    insertJob("b", { status: "new", prescore: 80, postedAt: "2026-12-14", skills: [] });
    insertJob("c", { status: "saved", prescore: 70, postedAt: "2026-12-14", skills: [] });

    expect(countJobs()).toBe(3);
    expect(countJobs({ status: "saved" })).toBe(2);
    expect(listJobs({ limit: 1, offset: 1 }).map((job) => job.uuid)).toEqual(["b"]);
    expect(listJobs({ status: "saved", limit: 1, offset: 1 }).map((job) => job.uuid)).toEqual(["c"]);
  });

  it("parses stored job arrays in the detail query", () => {
    insertJob("detail", { postedAt: "2026-12-14", skills: ["SQL", "Tableau"] });
    const job = getJob("detail");

    expect(job?.skills).toEqual(["SQL", "Tableau"]);
    expect(job?.employment_types).toEqual([]);
    expect(getJob("missing")).toBeNull();
  });

  it("recalculates saved job prescores when the profile changes", () => {
    saveProfile(profile(["python"]));
    insertJob("skills", { postedAt: "2026-12-14", skills: [" SQL ", "tableau"] });
    getDB().prepare(`
      INSERT INTO analyses (job_uuid, requirements_json, match_json, score, summary, model, created_at)
      VALUES ('skills', '[]', '[]', 70, '{}', 'test', '2026-12-14T00:00:00Z')
    `).run();
    saveProfile(profile(["SQL"]));

    expect(getDB().prepare("SELECT prescore FROM jobs WHERE uuid = 'skills'").get()).toEqual({ prescore: 50 });
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM analyses").get()).toEqual({ count: 0 });
  });

  it("keeps analyses when a profile is saved without changing its evidence", () => {
    const sameProfile = profile(["python"]);
    saveProfile(sameProfile);
    insertJob("same-profile", { postedAt: "2026-12-14", skills: ["python"] });
    getDB().prepare(`INSERT INTO analyses (job_uuid, requirements_json, match_json, score, summary, model, created_at)
      VALUES ('same-profile', '[]', '[]', 100, '{}', 'test', '2026-12-14T00:00:00Z')`).run();
    saveProfile(sameProfile);

    expect(getDB().prepare("SELECT COUNT(*) AS count FROM analyses").get()).toEqual({ count: 1 });
  });

  it("keeps analyses when only profile contact details change", () => {
    const sameEvidence = profile(["python"]);
    saveProfile(sameEvidence);
    insertJob("contact-only", { postedAt: "2026-12-14", skills: ["python"] });
    getDB().prepare(`INSERT INTO analyses (job_uuid, requirements_json, match_json, score, summary, model, created_at)
      VALUES ('contact-only', '[]', '[]', 100, '{}', 'test', '2026-12-14T00:00:00Z')`).run();
    saveProfile({ ...sameEvidence, email: "updated@example.test" });

    expect(getDB().prepare("SELECT COUNT(*) AS count FROM analyses").get()).toEqual({ count: 1 });
  });
});
