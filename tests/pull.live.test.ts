import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";
import { saveProfile } from "../src/lib/profile";
import { ensureJobDescription, runPull } from "../src/lib/pull";
import { htmlToText } from "../src/lib/profile";

describe.skipIf(process.env.MCF_LIVE_SMOKE !== "1")("MCF live smoke", () => {
  it("pulls one recent page into an isolated SQLite database", async () => {
    const originalCwd = process.cwd();
    const testDir = mkdtempSync(join(tmpdir(), "hanta-mcf-live-"));
    process.chdir(testDir);
    try {
      saveProfile({
        name: "Smoke Test", email: "", phone: "", links: [], summary: "", skills: [],
        experiences: [], projects: [], education: [],
        preferences: { targetTitles: ["data analyst"], employmentTypes: [], minSalary: null },
      });
      const result = await runPull(["data analyst"]);
      const jobs = getDB().prepare("SELECT COUNT(*) AS count FROM jobs").get() as { count: number };
      const firstJob = getDB().prepare("SELECT uuid FROM jobs ORDER BY posted_at DESC LIMIT 1").get() as { uuid: string };

      expect(result.ok).toBe(true);
      expect(result.newCount).toBeGreaterThan(0);
      expect(jobs.count).toBeGreaterThan(0);
      expect(htmlToText(await ensureJobDescription(firstJob.uuid)).length).toBeGreaterThan(0);
      expect(getDB().prepare("SELECT description_complete FROM jobs WHERE uuid = ?").get(firstJob.uuid))
        .toEqual({ description_complete: 1 });
    } finally {
      getDB().close();
      process.chdir(originalCwd);
      rmSync(testDir, { recursive: true, force: true });
    }
  });
});
