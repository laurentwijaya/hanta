import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAnalysis } from "../src/lib/analyze";
import { getJob } from "../src/lib/jobsQuery";
import { callLLM } from "../src/lib/llm";
import { getProfile } from "../src/lib/profile";
import { buildResume } from "../src/lib/resume";

vi.mock("../src/lib/analyze", () => ({ getAnalysis: vi.fn() }));
vi.mock("../src/lib/jobsQuery", () => ({ getJob: vi.fn() }));
vi.mock("../src/lib/llm", () => ({ callLLM: vi.fn() }));
vi.mock("../src/lib/profile", () => ({ getProfile: vi.fn() }));

const profile = {
  name: "Alex Tan", email: "alex@example.test", phone: "555-0101", links: [], summary: "",
  skills: ["sql", "airflow"],
  experiences: [{
    id: "experience-1", role: "Data Analyst", company: "Example Co", start: "2021", end: null,
    bullets: [{ id: "evidence-experience", text: "PRIVATE source experience bullet." }],
  }],
  projects: [{
    id: "project-1", name: "Forecasting", bullets: [{ id: "evidence-project", text: "PRIVATE source project bullet." }],
  }],
  education: [],
  preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
};

const emptyDraft = {
  summary: { text: "", sourceIds: [] }, skills: ["sql"], experience: [], projects: [],
};

const validDraft = {
  summary: { text: "Analyst with pipeline experience.", sourceIds: ["evidence-experience"] },
  skills: ["sql", "airflow"],
  experience: [{ bullets: [{ text: "PRIVATE generated experience bullet.", sourceId: "evidence-experience" }] }],
  projects: [{ bullets: [{ text: "PRIVATE generated project bullet.", sourceId: "evidence-project" }] }],
};

describe("resume evidence handling", () => {
  beforeEach(() => {
    vi.mocked(getJob).mockReturnValue({ uuid: "job-1", title: "Data Platform Engineer", skills: ["SQL", "Airflow"] } as never);
    vi.mocked(getProfile).mockReturnValue(profile as never);
    vi.mocked(getAnalysis).mockReturnValue({ requirements: [
      { text: "SQL", category: "must_have", label: "supported", evidenceId: "evidence-experience" },
      { text: "Airflow", category: "preferred", label: "transferable", evidenceId: "evidence-project" },
    ] } as never);
    vi.mocked(callLLM).mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("retries dropped citations and logs counts without resume text", async () => {
    vi.mocked(callLLM)
      .mockResolvedValueOnce({
        ...validDraft,
        summary: { text: "PRIVATE invalid summary.", sourceIds: ["wrong-summary-id"] },
        experience: [{ bullets: [{ text: "PRIVATE invalid experience.", sourceId: "wrong-experience-id" }] }],
        projects: [{ bullets: [{ text: "PRIVATE invalid project.", sourceId: "wrong-project-id" }] }],
      } as never)
      .mockResolvedValueOnce(validDraft as never);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});

    const resume = await buildResume("job-1");

    expect(callLLM).toHaveBeenCalledTimes(2);
    expect(vi.mocked(callLLM).mock.calls[0][0].system).toContain("Copy every sourceId exactly from the supplied evidence.");
    expect(vi.mocked(callLLM).mock.calls[0][0].system).toContain("Do not use placeholders or ellipses.");
    expect(vi.mocked(callLLM).mock.calls[0][0].system).not.toContain("...");
    expect(vi.mocked(callLLM).mock.calls[1][0].user).toContain("previous draft lost evidence while validating sourceIds");
    expect(resume.experience).toHaveLength(1);
    expect(resume.projects).toHaveLength(1);
    expect(resume.summary.sourceIds).toEqual(["evidence-experience"]);
    expect(warning).toHaveBeenCalledWith("Resume evidence selection:", {
      generatedExperienceBullets: 1,
      retainedExperienceBullets: 0,
      generatedProjectBullets: 1,
      retainedProjectBullets: 0,
      generatedSummarySources: 1,
      retainedSummarySources: 0,
      profileEvidenceBullets: 2,
      matchedExperienceBullets: 1,
      matchedProjectBullets: 1,
    });
    expect(JSON.stringify(warning.mock.calls)).not.toContain("PRIVATE");
  });

  it("keeps valid experience and project bullets when only summary citations are invalid", async () => {
    vi.mocked(callLLM)
      .mockResolvedValueOnce({
        ...validDraft,
        summary: { text: "PRIVATE unsupported summary.", sourceIds: ["wrong-summary-id"] },
      } as never)
      .mockResolvedValueOnce(emptyDraft as never);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});

    const resume = await buildResume("job-1");

    expect(callLLM).toHaveBeenCalledTimes(1);
    expect(resume.experience).toHaveLength(1);
    expect(resume.projects).toHaveLength(1);
    expect(resume.summary).toEqual({ text: "", sourceIds: [] });
    expect(warning).toHaveBeenCalledWith("Resume evidence selection:", {
      generatedExperienceBullets: 1,
      retainedExperienceBullets: 1,
      generatedProjectBullets: 1,
      retainedProjectBullets: 1,
      generatedSummarySources: 1,
      retainedSummarySources: 0,
      profileEvidenceBullets: 2,
      matchedExperienceBullets: 1,
      matchedProjectBullets: 1,
    });
    expect(JSON.stringify(warning.mock.calls)).not.toContain("PRIVATE");
  });

  it("drops a literal ellipsis summary instead of rendering it", async () => {
    vi.mocked(callLLM).mockResolvedValue({
      ...validDraft,
      summary: { text: "...", sourceIds: ["evidence-experience"] },
    } as never);

    const resume = await buildResume("job-1");

    expect(resume.summary).toEqual({ text: "", sourceIds: [] });
    expect(resume.experience).toHaveLength(1);
    expect(resume.projects).toHaveLength(1);
  });

  it("fails instead of returning a bare resume when retry still has no evidence-backed content", async () => {
    vi.mocked(getAnalysis).mockReturnValue({
      requirements: [{ text: "SQL", category: "must_have", label: "unclear", evidenceId: null }],
    } as never);
    vi.mocked(callLLM).mockResolvedValue(emptyDraft as never);

    await expect(buildResume("job-1")).rejects.toThrow("The model could not produce an evidence-backed resume. Review the profile evidence and retry.");
    expect(callLLM).toHaveBeenCalledTimes(2);
  });

  it("sends analysis-matched evidence IDs and requests deterministic output", async () => {
    vi.mocked(callLLM).mockResolvedValue(validDraft as never);

    await buildResume("job-1");

    const options = vi.mocked(callLLM).mock.calls[0][0];
    expect(JSON.parse(options.user).matchingEvidenceIds).toEqual({
      experience: ["evidence-experience"],
      projects: ["evidence-project"],
    });
    expect((options as unknown as { temperature: number }).temperature).toBe(0);
  });

  it("fills empty resume sections from analysis-supported profile evidence", async () => {
    vi.mocked(callLLM).mockResolvedValue({ ...emptyDraft, skills: [] } as never);

    const resume = await buildResume("job-1");

    expect(callLLM).toHaveBeenCalledTimes(2);
    expect(resume.skills).toEqual(["sql", "airflow"]);
    expect(resume.experience[0].bullets).toEqual([{ text: "PRIVATE source experience bullet.", sourceId: "evidence-experience" }]);
    expect(resume.projects[0].bullets).toEqual([{ text: "PRIVATE source project bullet.", sourceId: "evidence-project" }]);
  });

  it("retains the best usable draft when a retry returns no content", async () => {
    vi.mocked(getAnalysis).mockReturnValue({
      requirements: [{ text: "SQL", category: "must_have", label: "unclear", evidenceId: null }],
    } as never);
    vi.mocked(callLLM)
      .mockResolvedValueOnce({ ...validDraft, summary: { text: "x".repeat(7000), sourceIds: ["evidence-experience"] } } as never)
      .mockResolvedValueOnce(emptyDraft as never);

    const resume = await buildResume("job-1");

    expect(callLLM).toHaveBeenCalledTimes(2);
    expect(resume.summary.text).toHaveLength(7000);
    expect(resume.experience).toHaveLength(1);
    expect(resume.projects).toHaveLength(1);
  });
});
