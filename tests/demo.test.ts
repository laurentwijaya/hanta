import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";
import { clearDemo, isDemoMode, seedDemo } from "../src/lib/demoMode";
import { getProfile, saveProfile } from "../src/lib/profile";

describe("demo data", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-demo-"));
    process.chdir(testDir);
  });

  afterEach(() => {
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("seeds the fictional profile, jobs, analysis, stages, and suggestions", async () => {
    const result = await seedDemo();
    const db = getDB();
    const profile = getProfile()!;
    const evidenceIds = [...profile.experiences, ...profile.projects].flatMap((item) => item.bullets.map((bullet) => bullet.id));

    expect(result.jobs).toBeGreaterThanOrEqual(20);
    expect(db.prepare("SELECT COUNT(*) AS count FROM applications").get()).toEqual({ count: 6 });
    expect(db.prepare("SELECT COUNT(*) AS count FROM analyses").get()).toEqual({ count: 1 });
    expect(db.prepare("SELECT COUNT(*) AS count FROM suggestions").get()).toEqual({ count: 3 });
    expect(new Set(evidenceIds).size).toBe(evidenceIds.length);
    expect(isDemoMode()).toBe(true);
  });

  it("refuses to seed over a real profile unless forced", async () => {
    const realProfile = {
      name: "Real User", email: "", phone: "", links: [], summary: "Real data", skills: [],
      experiences: [], projects: [], education: [],
      preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
    };
    saveProfile(realProfile);

    await expect(seedDemo()).rejects.toThrow(/existing local data/);
    expect(getProfile()?.name).toBe("Real User");
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 0 });
  });

  it("backs up existing local data before a forced demo replacement", async () => {
    saveProfile({
      name: "Real User", email: "", phone: "", links: [], summary: "Real data", skills: [],
      experiences: [], projects: [], education: [],
      preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
    });

    const result = await seedDemo({ force: true });

    expect(result.backupPath).toBeTruthy();
    expect(existsSync(join(testDir, result.backupPath!))).toBe(true);
    expect(getProfile()?.name).toBe("Alex Tan");
  });

  it("clears demo rows while preserving non-demo rows and an edited profile", async () => {
    await seedDemo();
    const profile = getProfile()!;
    saveProfile({ ...profile, summary: "My edited profile" });
    getDB().prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?)")
      .run("real-job", "My real job", "2026-12-14", "2026-12-14");

    await clearDemo();

    expect(isDemoMode()).toBe(false);
    expect(getProfile()?.summary).toBe("My edited profile");
    expect(getDB().prepare("SELECT uuid FROM jobs").all()).toEqual([{ uuid: "real-job" }]);
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM applications").get()).toEqual({ count: 0 });
  });

  it("clears the demo profile, rows, suggestions, pulls, and demo settings", async () => {
    await seedDemo();

    await clearDemo();

    expect(getProfile()).toBeNull();
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 0 });
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM suggestions").get()).toEqual({ count: 0 });
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM pulls").get()).toEqual({ count: 0 });
    expect(isDemoMode()).toBe(false);
  });
});
