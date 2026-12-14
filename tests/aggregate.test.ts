import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";
import { skillDemand } from "../src/lib/aggregate";
import { saveProfile } from "../src/lib/profile";

const profile = {
  name: "Alex Tan", email: "", phone: "", links: [], summary: "", skills: [" Python "],
  experiences: [], projects: [], education: [],
  preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
};

function addAnalyzedJob(uuid: string, skills: string[], requirements: Array<{ text: string; category: string; quote: string }>) {
  const db = getDB();
  db.prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at, status, skills_json) VALUES (?, ?, ?, ?, 'saved', ?)")
    .run(uuid, uuid, "2026-12-14", "2026-12-14", JSON.stringify(skills));
  db.prepare(`
    INSERT INTO analyses (job_uuid, requirements_json, match_json, score, summary, model, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(uuid, JSON.stringify(requirements), "[]", 75, "{}", "test-model", "2026-12-14T00:00:00Z");
}

describe("skill demand aggregation", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-insights-"));
    process.chdir(testDir);
    saveProfile(profile);
  });

  afterEach(() => {
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("counts must-have and preferred skill demand over analyzed saved jobs", () => {
    addAnalyzedJob("job-1", ["Python", "SQL", "AWS"], [
      { text: "Python and SQL", category: "must_have", quote: "Python and SQL required" },
      { text: "AWS", category: "preferred", quote: "AWS preferred" },
      { text: "Build reports", category: "responsibility", quote: "Build reports" },
    ]);
    addAnalyzedJob("job-2", ["Python", "Docker"], [
      { text: "Python", category: "must_have", quote: "Python required" },
      { text: "Docker", category: "preferred", quote: "Docker a plus" },
    ]);
    addAnalyzedJob("job-3", ["SQL"], [
      { text: "SQL", category: "must_have", quote: "SQL required" },
    ]);

    const result = skillDemand();
    expect(result.n).toBe(3);
    expect(result.rows).toEqual([
      { skill: "Python", mustHaveCount: 2, preferredCount: 0, priority: 6, gapForUser: false },
      { skill: "SQL", mustHaveCount: 2, preferredCount: 0, priority: 6, gapForUser: true },
      { skill: "AWS", mustHaveCount: 0, preferredCount: 1, priority: 1, gapForUser: true },
      { skill: "Docker", mustHaveCount: 0, preferredCount: 1, priority: 1, gapForUser: true },
    ]);
    expect(result.n < 10).toBe(true);
  });

  it("returns no rows and a zero sample when no jobs have analyses", () => {
    expect(skillDemand()).toEqual({ rows: [], n: 0 });
  });

  it("matches short and punctuation-heavy skills as tokens rather than substrings", () => {
    addAnalyzedJob("tokens", ["Go", "C++"], [
      { text: "Good tooling uses C++", category: "must_have", quote: "C++ required" },
    ]);

    expect(skillDemand().rows).toEqual([
      { skill: "C++", mustHaveCount: 1, preferredCount: 0, priority: 3, gapForUser: true },
    ]);
  });
});
