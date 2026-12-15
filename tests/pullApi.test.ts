import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDB } from "../src/lib/db";
import { saveProfile } from "../src/lib/profile";
import { GET, POST } from "../src/app/api/pull/route";
import searchFixture from "./fixtures/mcf-result.json";

const profile = {
  name: "Alex Tan", email: "", phone: "", links: [], summary: "", skills: [],
  experiences: [], projects: [], education: [],
  preferences: { targetTitles: ["data analyst", "machine learning engineer"], employmentTypes: [], minSalary: null },
};

describe("pull API", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-pull-api-"));
    process.chdir(testDir);
    saveProfile(profile);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("initializes configured keywords from profile preferences", async () => {
    expect(await (await GET()).json()).toEqual({ keywords: profile.preferences.targetTitles });
  });

  it("rejects more than three or unconfigured keywords", async () => {
    const tooMany = await POST(new Request("http://localhost/api/pull", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ keywords: ["a", "b", "c", "d"] }),
    }));
    const unconfigured = await POST(new Request("http://localhost/api/pull", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ keywords: ["unknown role"] }),
    }));

    expect(tooMany.status).toBe(400);
    expect(unconfigured.status).toBe(400);
  });

  it("runs a selected configured keyword and returns its pull result", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T00:00:00Z"));
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ results: [searchFixture] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })));
    vi.stubGlobal("fetch", fetchMock);

    const request = POST(new Request("http://localhost/api/pull", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ keywords: ["data analyst"] }),
    }));
    await vi.runAllTimersAsync();
    const response = await request;

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, newCount: 1 });
  });
});
