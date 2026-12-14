import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";

describe("getDB", () => {
  let originalCwd: string;
  let testDir: string;
  let db: ReturnType<typeof getDB>;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-db-"));
    process.chdir(testDir);
    db = getDB();
  });

  afterEach(() => {
    db.close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("creates all seven tables and round-trips the profile JSON", () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((row) => (row as { name: string }).name)
      .sort();

    expect(tables).toEqual([
      "analyses",
      "applications",
      "jobs",
      "profile",
      "pulls",
      "settings",
      "suggestions",
    ]);

    const profile = { name: "Alex Tan", skills: ["python"] };
    db.prepare("INSERT INTO profile (id, json) VALUES (1, ?)").run(JSON.stringify(profile));
    const stored = db.prepare("SELECT json FROM profile WHERE id = 1").get() as { json: string };

    expect(JSON.parse(stored.json)).toEqual(profile);
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
  });
});
