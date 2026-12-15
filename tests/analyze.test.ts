import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDB } from "../src/lib/db";
import { analyzeJob, verifyQuote } from "../src/lib/analyze";
import { callLLM } from "../src/lib/llm";
import { saveProfile } from "../src/lib/profile";

vi.mock("../src/lib/llm", () => ({ callLLM: vi.fn() }));

const profile = {
  name: "Alex Tan", email: "alex@example.com", phone: "secret-phone", links: ["https://example.test"],
  summary: "Free text not sent to analysis.", skills: ["sql"],
  experiences: [{
    id: "experience-1", role: "Analyst", company: "Example Co", start: "2022", end: null,
    bullets: [{ id: "evidence-1", text: "Built SQL reporting pipelines." }],
  }],
  projects: [], education: [],
  preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
};

const response = {
  requirements: [
    { text: "SQL", category: "must_have", quote: "SQL is required", label: "supported", evidenceId: "evidence-1" },
    { text: "Cloud", category: "preferred", quote: "Cloud exposure preferred", label: "transferable", evidenceId: "evidence-1" },
    { text: "Fabricated", category: "responsibility", quote: "Fabricated quote", label: "gap", evidenceId: null },
    { text: "Uncited", category: "preferred", quote: "SQL is required", label: "supported", evidenceId: "missing-id" },
  ],
  summary: { text: "SQL reporting experience", sourceIds: ["evidence-1", "missing-id"] },
};

describe("job analysis", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-analysis-"));
    process.chdir(testDir);
    vi.stubEnv("LLM_MODEL", "Qwen4-35B-A3B");
    saveProfile(profile);
    getDB().prepare(`
      INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at, description_html, description_complete, skills_json)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `).run("job-1", "Data Analyst", "2026-12-14", "2026-12-14", "<p>SQL is required. Cloud exposure preferred.</p>", "[]");
    vi.mocked(callLLM).mockResolvedValue(response as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("calculates the pinned score and validates evidence ids and job quotes", async () => {
    const analysis = await analyzeJob("job-1");

    expect(analysis.score).toBe(78);
    expect(analysis.requirements[0].evidenceId).toBe("evidence-1");
    expect(analysis.requirements[3].evidenceId).toBeNull();
    expect(analysis.requirements[3].label).toBe("unclear");
    expect(analysis.requirements[2].quote).toBeNull();
    expect(analysis.summary.sourceIds).toEqual(["evidence-1"]);
    expect(analysis.model).toBe("Qwen4-35B-A3B");
    expect(getDB().prepare("SELECT status FROM jobs WHERE uuid = 'job-1'").get()).toEqual({ status: "saved" });
  });

  it("sends full plain-text job description and only relevant profile evidence", async () => {
    await analyzeJob("job-1");
    const options = vi.mocked(callLLM).mock.calls[0][0];

    expect(options.user).toContain("SQL is required. Cloud exposure preferred.");
    expect(options.user).toContain("Built SQL reporting pipelines.");
    expect(options.user).not.toContain("secret-phone");
    expect(options.user).not.toContain("Free text not sent to analysis.");
  });

  it("hides experience summary text without a valid citation and returns no score for unweighted items", async () => {
    vi.mocked(callLLM).mockResolvedValue({
      requirements: [{ text: "Lead meetings", category: "responsibility", quote: "Lead meetings", label: "unclear", evidenceId: null }],
      summary: { text: "Unsupported experience claim", sourceIds: ["missing-id"] },
    } as never);

    const analysis = await analyzeJob("job-1");

    expect(analysis.score).toBeNull();
    expect(analysis.summary).toEqual({ text: "", sourceIds: [] });
  });

  it("discards an analysis if profile evidence changes while the model is running", async () => {
    vi.mocked(callLLM).mockImplementation(async () => {
      saveProfile({ ...profile, skills: ["python"] });
      return response as never;
    });

    await expect(analyzeJob("job-1")).rejects.toThrow("Profile changed while the job was being analyzed. Retry the analysis.");
    expect(getDB().prepare("SELECT status FROM jobs WHERE uuid = 'job-1'").get()).toEqual({ status: "new" });
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM analyses").get()).toEqual({ count: 0 });
  });

  it("keeps a job visible and unanalyzed when the model call fails", async () => {
    vi.mocked(callLLM).mockRejectedValue(new Error("model offline"));

    await expect(analyzeJob("job-1")).rejects.toThrow("model offline");
    expect(getDB().prepare("SELECT status FROM jobs WHERE uuid = 'job-1'").get()).toEqual({ status: "new" });
    expect(getDB().prepare("SELECT COUNT(*) AS count FROM analyses").get()).toEqual({ count: 0 });
  });
});

describe("verifyQuote", () => {
  it("accepts whitespace/case differences and rejects fabricated text", () => {
    expect(verifyQuote("  SQL IS   required ", "SQL is required for this role.")).toBe(true);
    expect(verifyQuote("Cloud is mandatory", "SQL is required for this role.")).toBe(false);
  });
});
