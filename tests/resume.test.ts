import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDB } from "../src/lib/db";
import { callLLM } from "../src/lib/llm";
import { saveProfile } from "../src/lib/profile";
import { buildResume, estimatePageFit, type ResumeDoc } from "../src/lib/resume";

vi.mock("../src/lib/llm", () => ({ callLLM: vi.fn() }));

const profile = {
  name: "Alex Tan", email: "alex@example.com", phone: "555-0101", links: ["https://example.test"],
  summary: "Unsent contact-adjacent summary", skills: ["sql", "python"],
  experiences: [{
    id: "experience-1", role: "Data Analyst", company: "Example Co", start: "2022", end: null,
    bullets: [{ id: "evidence-1", text: "Built SQL reporting pipelines." }],
  }],
  projects: [{ id: "project-1", name: "Forecasting", bullets: [{ id: "evidence-2", text: "Built a forecasting model." }] }],
  education: [{ id: "education-1", school: "Example University", credential: "BSc", year: "2021" }],
  preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
};

const validResume = {
  summary: { text: "Analyst with SQL reporting experience.", sourceIds: ["evidence-1", "missing-id"] },
  skills: ["sql", "invented-skill"],
  experience: [{ bullets: [
    { text: "Improved reports with SQL.", sourceId: "evidence-1" },
    { text: "Invented achievement.", sourceId: "missing-id" },
  ] }],
  projects: [{ bullets: [{ text: "Built a forecast.", sourceId: "evidence-2" }] }],
};

describe("tailored resume", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-resume-"));
    process.chdir(testDir);
    saveProfile(profile);
    getDB().prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?)")
      .run("job-1", "Analytics Engineer", "2026-12-14", "2026-12-14");
    getDB().prepare(`
      INSERT INTO analyses (job_uuid, requirements_json, match_json, score, summary, model, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run("job-1", JSON.stringify([{ text: "SQL", category: "must_have", quote: "SQL required" }]), "[]", 90, JSON.stringify({ text: "", sourceIds: [] }), "test-model", "2026-12-14T00:00:00Z");
    vi.mocked(callLLM).mockResolvedValue(validResume as never);
  });

  afterEach(() => {
    vi.clearAllMocks();
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("drops unknown citations, validates skills, and uses stored experience metadata", async () => {
    const resume = await buildResume("job-1");
    const prompt = vi.mocked(callLLM).mock.calls[0][0].user;

    expect(resume.summary).toEqual({ text: "Analyst with SQL reporting experience.", sourceIds: ["evidence-1"] });
    expect(resume.skills).toEqual(["sql"]);
    expect(resume.experience).toEqual([{
      role: "Data Analyst", company: "Example Co", dates: "2022 – Present",
      bullets: [{ text: "Improved reports with SQL.", sourceId: "evidence-1" }],
    }]);
    expect(resume.projects[0].bullets).toEqual([{ text: "Built a forecast.", sourceId: "evidence-2" }]);
    expect(resume.education).toEqual(profile.education);
    expect(prompt).toContain("Analytics Engineer");
    expect(prompt).not.toContain("555-0101");
    expect(prompt).not.toContain("Unsent contact-adjacent summary");
  });

  it("retries once when the rendered estimate exceeds two pages", async () => {
    vi.mocked(callLLM)
      .mockResolvedValueOnce({ ...validResume, summary: { text: "x".repeat(7000), sourceIds: ["evidence-1"] } } as never)
      .mockResolvedValueOnce(validResume as never);

    await buildResume("job-1");

    expect(callLLM).toHaveBeenCalledTimes(2);
    expect(vi.mocked(callLLM).mock.calls[1][0].user).toContain("fit within two pages");
  });
});

describe("resume page fit estimate", () => {
  it("warns on a thin second page and on content exceeding two pages", () => {
    const doc = (text: string): ResumeDoc => ({ summary: { text, sourceIds: ["evidence-1"] }, skills: [], experience: [], projects: [], education: [] });
    expect(estimatePageFit(doc("x".repeat(3500))).lastPageFill)
      .toBeCloseTo(0.09, 2);
    expect(estimatePageFit(doc("x".repeat(3500))).thinLastPage)
      .toBe(true);
    expect(estimatePageFit(doc("x".repeat(7000))).overTwoPages)
      .toBe(true);
  });
});
