import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";
import { POST } from "../src/app/api/jobs/[uuid]/status/route";

describe("job status API", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-status-"));
    process.chdir(testDir);
    getDB().prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?)")
      .run("job-1", "Analyst", "2026-12-14", "2026-12-14");
  });

  afterEach(() => {
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("saves and dismisses an existing job", async () => {
    const params = Promise.resolve({ uuid: "job-1" });
    const saved = await POST(new Request("http://localhost/api/jobs/job-1/status", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "saved" }),
    }), { params });
    const dismissed = await POST(new Request("http://localhost/api/jobs/job-1/status", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "dismissed" }),
    }), { params });

    expect(saved.status).toBe(200);
    expect(dismissed.status).toBe(200);
    expect(getDB().prepare("SELECT status FROM jobs WHERE uuid = 'job-1'").get()).toEqual({ status: "dismissed" });
  });

  it("rejects cross-origin writes without changing job status", async () => {
    const response = await POST(new Request("http://localhost/api/jobs/job-1/status", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ status: "dismissed" }),
    }), { params: Promise.resolve({ uuid: "job-1" }) });

    expect(response.status).toBe(403);
    expect(getDB().prepare("SELECT status FROM jobs WHERE uuid = 'job-1'").get()).toEqual({ status: "new" });
  });

  it("rejects invalid statuses and missing jobs", async () => {
    const invalid = await POST(new Request("http://localhost/api/jobs/job-1/status", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "new" }),
    }), { params: Promise.resolve({ uuid: "job-1" }) });
    const missing = await POST(new Request("http://localhost/api/jobs/missing/status", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "saved" }),
    }), { params: Promise.resolve({ uuid: "missing" }) });

    expect(invalid.status).toBe(400);
    expect(missing.status).toBe(404);
  });
});
