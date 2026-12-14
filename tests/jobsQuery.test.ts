import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";
import { saveProfile } from "../src/lib/profile";
import { getJob, listJobs } from "../src/lib/jobsQuery";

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
    saveProfile(profile(["SQL"]));

    expect(getDB().prepare("SELECT prescore FROM jobs WHERE uuid = 'skills'").get()).toEqual({ prescore: 50 });
  });
});
