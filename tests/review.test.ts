import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDB } from "../src/lib/db";
import { callLLM } from "../src/lib/llm";
import { saveProfile } from "../src/lib/profile";
import { buildReview } from "../src/lib/review";
import { isSmallSample } from "../src/lib/applications";

vi.mock("../src/lib/llm", () => ({ callLLM: vi.fn() }));

const profile = {
  name: "Alex Tan", email: "alex@example.com", phone: "secret-phone", links: [], summary: "Unsent summary", skills: ["python"],
  experiences: [{
    id: "experience-1", role: "Analyst", company: "Example Co", start: "2022", end: null,
    bullets: [{ id: "evidence-1", text: "Built Python reporting pipelines." }],
  }],
  projects: [], education: [],
  preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
};

function seedMetrics() {
  const db = getDB();
  db.prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at, status, skills_json) VALUES (?, ?, ?, ?, 'saved', ?)")
    .run("interview-job", "Analyst", "2026-12-01", "2026-12-14", JSON.stringify(["Python"]));
  db.prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at, status, skills_json) VALUES (?, ?, ?, ?, 'saved', ?)")
    .run("rejected-job", "Analyst 2", "2026-12-02", "2026-12-14", JSON.stringify(["SQL"]));
  db.prepare(`INSERT INTO analyses (job_uuid, requirements_json, match_json, score, summary, model, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run("interview-job", JSON.stringify([{ text: "Python", category: "must_have", quote: "Python required" }]), "[]", 80, "{}", "test", "2026-12-14T00:00:00Z");
  db.prepare("INSERT INTO applications (job_uuid, stage, applied_at, interview_at, updated_at, notes) VALUES (?, ?, ?, ?, ?, ?)")
    .run("interview-job", "interview", "2026-12-01", "2026-12-06", "2026-12-06T00:00:00Z", "");
  db.prepare("INSERT INTO applications (job_uuid, stage, applied_at, interview_at, updated_at, notes) VALUES (?, ?, ?, ?, ?, ?)")
    .run("rejected-job", "rejected", "2026-12-02", null, "2026-12-10T00:00:00Z", "");
}

describe("weekly review builder", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-review-"));
    process.chdir(testDir);
    saveProfile(profile);
    seedMetrics();
  });

  afterEach(() => {
    vi.clearAllMocks();
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("keeps deterministic metrics and suppresses narrative with an unprovided metric", async () => {
    vi.mocked(callLLM).mockResolvedValue({
      observations: [{ text: "Your interview rate was 99%.", sourceIds: ["evidence-1"] }],
      suggestedProfileUpdates: [], suggestedLearning: [], caveats: [],
    } as never);

    const review = await buildReview();

    expect(review.metrics.funnel.applied).toBe(2);
    expect(review.metrics.medianDaysAppliedToInterview).toEqual({ value: 5, n: 1 });
    expect(review.narrative).toBeNull();
    expect(review.narrativeUnavailable).toBe("narrative unavailable (validation failed)");
  });

  it("validates and keeps only profile source ids in narrative items", async () => {
    vi.mocked(callLLM).mockResolvedValue({
      observations: [{ text: "You applied to 2 jobs and reached 100% response by this measure.", sourceIds: ["missing", "evidence-1"] }],
      suggestedProfileUpdates: [{ text: "Add the reporting pipeline result.", sourceIds: ["evidence-1", "missing"] }],
      suggestedLearning: [{ text: "Explore analytics engineering.", sourceIds: ["evidence-1"] }],
      caveats: ["Small sample."],
    } as never);

    const review = await buildReview();
    const prompt = vi.mocked(callLLM).mock.calls[0][0].user;

    expect(review.narrativeUnavailable).toBeNull();
    expect(review.narrative?.observations[0].sourceIds).toEqual(["evidence-1"]);
    expect(review.narrative?.suggestedProfileUpdates[0].sourceIds).toEqual(["evidence-1"]);
    expect(prompt).not.toContain("secret-phone");
    expect(prompt).not.toContain("Unsent summary");
  });

  it("does not show narrative items whose profile citations are all invalid", async () => {
    vi.mocked(callLLM).mockResolvedValue({
      observations: [{ text: "There were 2 applications tracked.", sourceIds: ["missing-id"] }],
      suggestedProfileUpdates: [{ text: "Add a project result.", sourceIds: ["missing-id"] }],
      suggestedLearning: [{ text: "Explore analytics engineering.", sourceIds: ["evidence-1"] }],
      caveats: [],
    } as never);

    const review = await buildReview();

    expect(review.narrative?.observations).toEqual([]);
    expect(review.narrative?.suggestedProfileUpdates).toEqual([]);
    expect(review.narrative?.suggestedLearning).toHaveLength(1);
  });

  it("flags small samples for application rates and durations", async () => {
    vi.mocked(callLLM).mockResolvedValue({
      observations: [{ text: "Two applications were tracked.", sourceIds: ["evidence-1"] }],
      suggestedProfileUpdates: [], suggestedLearning: [], caveats: [],
    } as never);

    const review = await buildReview();
    expect(isSmallSample(review.metrics.funnel.responseRate!.n)).toBe(true);
    expect(isSmallSample(review.metrics.medianDaysAppliedToInterview!.n)).toBe(true);
  });
});
