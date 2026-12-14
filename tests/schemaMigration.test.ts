import Database from "better-sqlite3";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";

describe("database schema migration", () => {
  it("adds salary_type to an existing jobs table without losing rows", () => {
    const originalCwd = process.cwd();
    const testDir = mkdtempSync(join(tmpdir(), "hanta-migration-"));
    let db: ReturnType<typeof getDB> | undefined;
    try {
      process.chdir(testDir);
      mkdirSync(join(testDir, "data"), { recursive: true });
      const legacy = new Database(join(testDir, "data/hanta.db"));
      legacy.exec(`
        CREATE TABLE jobs (
          uuid TEXT PRIMARY KEY, title TEXT NOT NULL, company TEXT, salary_min INTEGER, salary_max INTEGER,
          employment_types TEXT, position_level TEXT, categories TEXT, skills_json TEXT, description_html TEXT,
          posted_at TEXT, expires_at TEXT, url TEXT, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'new', prescore INTEGER
        );
        INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at) VALUES ('existing', 'Analyst', 'now', 'now');
      `);
      legacy.close();

      db = getDB();
      const columns = db.pragma("table_info(jobs)") as Array<{ name: string }>;
      const row = db.prepare("SELECT uuid, title FROM jobs WHERE uuid = 'existing'").get();

      expect(columns.map((column) => column.name)).toContain("salary_type");
      expect(columns.map((column) => column.name)).toContain("district");
      expect(row).toEqual({ uuid: "existing", title: "Analyst" });
    } finally {
      db?.close();
      process.chdir(originalCwd);
      rmSync(testDir, { recursive: true, force: true });
    }
  });
});
