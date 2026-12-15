import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDB } from "../src/lib/db";
import { ensureJobDescription } from "../src/lib/pull";
import { fetchJobDetail, normalizeJob, searchJobs } from "../src/lib/mcf";
import searchFixture from "./fixtures/mcf-result.json";
import detailFixture from "./fixtures/mcf-detail.json";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("MCF client", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("normalizes the search result fields used by Hanta", () => {
    expect(normalizeJob(searchFixture)).toMatchObject({
      uuid: "job-uuid-1",
      title: "Data Analyst",
      company: "Example Analytics",
      salary_min: 3000,
      salary_max: 3450,
      salary_type: "Monthly",
      employment_types: ["Contract"],
      position_level: "Junior Executive",
      categories: ["Information Technology"],
      skills: ["Tableau", "SQL"],
      district: "Central",
      posted_at: "2026-12-14",
      expires_at: "2027-01-13",
      url: "https://example.test/jobs/job-uuid-1",
      description_html: null,
    });
  });

  it("uses nulls when salary and both company fields are missing", () => {
    const normalized = normalizeJob({ ...searchFixture, salary: undefined, postedCompany: undefined, hiringCompany: undefined });
    expect(normalized.company).toBeNull();
    expect(normalized.salary_min).toBeNull();
    expect(normalized.salary_max).toBeNull();
    expect(normalized.salary_type).toBeNull();
    expect(normalizeJob({ ...searchFixture, postedCompany: undefined, hiringCompany: { name: "Fallback Co" } }).company)
      .toBe("Fallback Co");
  });

  it("sends the pinned search request and returns its results", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({ results: [searchFixture] })));
    vi.stubGlobal("fetch", fetchMock);
    const results = await searchJobs("data analyst", 0);
    await searchJobs("data engineer", 0, ["Full-time"]);

    expect(results).toHaveLength(1);
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.mycareersfuture.gov.sg/v2/search?limit=100&page=0");
    expect(options.headers).toMatchObject({ "mcf-client": "jobseeker" });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(options.body))).toEqual({ sessionId: "", search: "data analyst", sortBy: ["new_posting_date"] });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).toEqual({
      sessionId: "", search: "data engineer", sortBy: ["new_posting_date"], employmentTypes: ["Full-time"],
    });
  });

  it("fetches and caches a missing full description on demand", async () => {
    const originalCwd = process.cwd();
    const testDir = mkdtempSync(join(tmpdir(), "hanta-description-"));
    process.chdir(testDir);
    try {
      const db = getDB();
      db.prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?)")
        .run("job-uuid-1", "Data Analyst", "2026-12-14", "2026-12-14");
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(detailFixture));
      vi.stubGlobal("fetch", fetchMock);

      expect(await ensureJobDescription("job-uuid-1")).toBe(detailFixture.description);
      expect(await ensureJobDescription("job-uuid-1")).toBe(detailFixture.description);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(db.prepare("SELECT description_complete FROM jobs WHERE uuid = ?").get("job-uuid-1"))
        .toEqual({ description_complete: 1 });
    } finally {
      getDB().close();
      process.chdir(originalCwd);
      rmSync(testDir, { recursive: true, force: true });
    }
  });

  it("uses cached authoritative detail without fetching it again", async () => {
    const originalCwd = process.cwd();
    const testDir = mkdtempSync(join(tmpdir(), "hanta-description-existing-"));
    process.chdir(testDir);
    try {
      const db = getDB();
      db.prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at, description_html, description_complete) VALUES (?, ?, ?, ?, ?, 1)")
        .run("job-uuid-1", "Data Analyst", "2026-12-14", "2026-12-14", detailFixture.description);
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      expect(await ensureJobDescription("job-uuid-1")).toBe(detailFixture.description);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      getDB().close();
      process.chdir(originalCwd);
      rmSync(testDir, { recursive: true, force: true });
    }
  });

  it("replaces a nonempty search preview with authoritative detail text", async () => {
    const originalCwd = process.cwd();
    const testDir = mkdtempSync(join(tmpdir(), "hanta-description-preview-"));
    process.chdir(testDir);
    try {
      const db = getDB();
      db.prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at, description_html) VALUES (?, ?, ?, ?, ?)")
        .run("job-uuid-1", "Data Analyst", "2026-12-14", "2026-12-14", "<p>Short preview</p>");
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(detailFixture));
      vi.stubGlobal("fetch", fetchMock);

      expect(await ensureJobDescription("job-uuid-1")).toBe(detailFixture.description);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(db.prepare("SELECT description_complete FROM jobs WHERE uuid = ?").get("job-uuid-1"))
        .toEqual({ description_complete: 1 });
    } finally {
      getDB().close();
      process.chdir(originalCwd);
      rmSync(testDir, { recursive: true, force: true });
    }
  });

  it("retries one server error and spaces concurrent requests by at least one second", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.now() + 60_000));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({}, 503))
      .mockResolvedValueOnce(jsonResponse(detailFixture))
      .mockResolvedValueOnce(jsonResponse(detailFixture));
    vi.stubGlobal("fetch", fetchMock);

    const first = fetchJobDetail("job-uuid-1");
    const second = fetchJobDetail("job-uuid-2");
    const both = Promise.all([first, second]);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await both;

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("retries a rejected network request once", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.now() + 60_000));
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("request timed out"))
      .mockResolvedValueOnce(jsonResponse(detailFixture));
    vi.stubGlobal("fetch", fetchMock);
    const request = fetchJobDetail("job-uuid-1");
    await vi.runAllTimersAsync();

    await expect(request).resolves.toEqual(detailFixture);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects an invalid search response envelope", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.now() + 60_000));
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ items: [searchFixture] }));
    vi.stubGlobal("fetch", fetchMock);
    const request = searchJobs("data analyst", 0).then(() => null, (error: unknown) => error);
    await vi.runAllTimersAsync();
    expect(await request).toMatchObject({ message: expect.stringContaining("results array") });
  });
});
