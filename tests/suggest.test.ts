import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDB } from "../src/lib/db";
import { callLLM } from "../src/lib/llm";
import { saveProfile } from "../src/lib/profile";
import { actOnSuggestion, getSuggestions, suggestAdjacentRoles } from "../src/lib/suggest";
import { getPullKeywords } from "../src/lib/pull";

vi.mock("../src/lib/llm", () => ({ callLLM: vi.fn() }));

const profile = {
  name: "Alex Tan", email: "alex@example.com", phone: "secret-phone", links: [],
  summary: "Unsent summary", skills: ["sql"],
  experiences: [{
    id: "experience-1", role: "Analyst", company: "Example Co", start: "2022", end: null,
    bullets: [{ id: "evidence-1", text: "Built SQL reporting pipelines." }],
  }],
  projects: [], education: [],
  preferences: { targetTitles: ["Data Analyst"], employmentTypes: [], minSalary: null },
};

describe("adjacent role suggestions", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-suggestions-"));
    process.chdir(testDir);
    saveProfile(profile);
    getDB().prepare("INSERT INTO jobs (uuid, title, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?)")
      .run("job-1", "Analytics Engineer", "2026-12-14", "2026-12-14");
  });

  afterEach(() => {
    vi.clearAllMocks();
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("stores at most five suggestions and removes invalid source ids", async () => {
    vi.mocked(callLLM).mockResolvedValue({
      suggestions: Array.from({ length: 6 }, (_, index) => ({
        value: index === 0 ? "Analytics Engineer" : `Role ${index}`,
        rationale: "Your SQL reporting work may transfer.",
        sourceIds: index === 1 ? ["missing-id"] : ["evidence-1", "extra-invalid-id"],
      })),
    } as never);

    const suggestions = await suggestAdjacentRoles();
    const prompt = vi.mocked(callLLM).mock.calls[0][0].user;

    expect(suggestions).toHaveLength(5);
    expect(suggestions.find((suggestion) => suggestion.value === "Analytics Engineer")?.sourceIds).toEqual(["evidence-1"]);
    expect(suggestions.some((suggestion) => suggestion.value === "Role 1")).toBe(false);
    expect(suggestions.every((suggestion) => suggestion.sourceIds.length === 1 && suggestion.sourceIds[0] === "evidence-1")).toBe(true);
    expect(prompt).toContain("SQL");
    expect(prompt).toContain("Analytics Engineer");
    expect(prompt).not.toContain("secret-phone");
    expect(prompt).not.toContain("Unsent summary");
    expect(getSuggestions()).toHaveLength(5);
  });

  it("adds accepted suggestions to pull keywords and updates their status", async () => {
    vi.mocked(callLLM).mockResolvedValue({
      suggestions: [{ value: "Analytics Engineer", rationale: "Matches your SQL work.", sourceIds: ["evidence-1"] }],
    } as never);
    const [suggestion] = await suggestAdjacentRoles();

    const accepted = actOnSuggestion(suggestion.id, "accepted");

    expect(accepted.status).toBe("accepted");
    expect(getPullKeywords()).toEqual(["Data Analyst", "Analytics Engineer"]);
    expect(getDB().prepare("SELECT status FROM suggestions WHERE id = ?").get(suggestion.id)).toEqual({ status: "accepted" });
  });
});
