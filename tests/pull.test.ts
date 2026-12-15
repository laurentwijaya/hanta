import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDB } from "../src/lib/db";
import { saveProfile } from "../src/lib/profile";
import { runPull } from "../src/lib/pull";
import searchFixture from "./fixtures/mcf-result.json";

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

const profile = {
  name: "Alex Tan", email: "", phone: "", links: [], summary: "", skills: ["sql"],
  experiences: [], projects: [], education: [],
  preferences: { targetTitles: ["data analyst"], employmentTypes: [], minSalary: null },
};

describe("pull pipeline", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-pull-"));
    process.chdir(testDir);
    saveProfile(profile);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("deduplicates jobs across keywords and never resets an existing status", async () => {
    let requestCount = 0;
    const fetchMock = vi.fn().mockImplementation(() => {
      requestCount += 1;
      const result = requestCount === 1 ? searchFixture : { ...searchFixture, description: "<p>Search preview</p>" };
      return Promise.resolve(jsonResponse({ results: [result] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = runPull(["data analyst"]);
    await vi.runAllTimersAsync();
    expect(await first).toMatchObject({ ok: true, newCount: 1 });
    expect(getDB().prepare("SELECT prescore, salary_type, district FROM jobs WHERE uuid = ?").get(searchFixture.uuid))
      .toEqual({ prescore: 50, salary_type: "Monthly", district: "Central" });
    getDB().prepare("UPDATE jobs SET status = 'saved', description_html = ?, description_complete = 1 WHERE uuid = ?")
      .run("<p>Authoritative detail text.</p>", searchFixture.uuid);

    const second = runPull(["data analyst", "analyst"]);
    await vi.runAllTimersAsync();
    expect(await second).toEqual({ ok: true, newCount: 0 });
    expect(getDB().prepare("SELECT status, description_html, description_complete FROM jobs WHERE uuid = ?").get(searchFixture.uuid))
      .toEqual({ status: "saved", description_html: "<p>Authoritative detail text.</p>", description_complete: 1 });
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 1 });
  });

  it("recomputes prescores when the profile changes during a pull", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => {
      await gate;
      return jsonResponse({ results: [searchFixture] });
    }));

    const pull = runPull(["data analyst"]);
    await vi.advanceTimersByTimeAsync(1500);
    saveProfile({ ...profile, skills: ["SQL", "Tableau"] });
    release();
    await vi.runAllTimersAsync();

    expect(await pull).toMatchObject({ ok: true, newCount: 1 });
    expect(getDB().prepare("SELECT prescore FROM jobs WHERE uuid = ?").get(searchFixture.uuid)).toEqual({ prescore: 100 });
  });

  it("filters postings older than the configured window", async () => {
    const oldJob = { ...searchFixture, metadata: { ...searchFixture.metadata, newPostingDate: "2026-12-01" } };
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({ results: [oldJob] })));
    vi.stubGlobal("fetch", fetchMock);

    const pull = runPull(["data analyst"]);
    await vi.runAllTimersAsync();

    expect(await pull).toMatchObject({ ok: true, newCount: 0 });
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM jobs").get()).toEqual({ count: 0 });
  });

  it("stores a full description supplied by the search result", async () => {
    const result = { ...searchFixture, description: "<p>Full posting text.</p>" };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({ results: [result] }))));

    const pull = runPull(["data analyst"]);
    await vi.runAllTimersAsync();
    await pull;

    expect(getDB().prepare("SELECT description_html, description_complete FROM jobs WHERE uuid = ?").get(searchFixture.uuid))
      .toEqual({ description_html: result.description, description_complete: 0 });
  });

  it("rejects more than three keywords before making a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(runPull(["one", "two", "three", "four"])).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("records a failed pull when MCF returns an unexpected response shape", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({ items: [] }))));

    const pull = runPull(["data analyst"]);
    await vi.runAllTimersAsync();

    expect(await pull).toMatchObject({ ok: false, newCount: 0 });
    expect(getDB().prepare("SELECT ok FROM pulls ORDER BY id DESC LIMIT 1").get()).toEqual({ ok: 0 });
  });
});
