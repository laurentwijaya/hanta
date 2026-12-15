import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";
import { getProfile, htmlToText, saveProfile } from "../src/lib/profile";

const profile = {
  name: "Alex Tan",
  email: "alex@example.com",
  phone: "",
  links: [],
  summary: "Data analyst",
  skills: ["  Python ", "SQL"],
  experiences: [
    {
      id: "experience-1",
      role: "Analyst",
      company: "Example Co",
      start: "2022-01",
      end: null,
      bullets: [{ id: "evidence-1", text: "Built a reporting pipeline." }],
    },
  ],
  projects: [{ id: "project-1", name: "Portfolio", bullets: [{ id: "evidence-2", text: "Created a dashboard." }] }],
  education: [{ id: "education-1", school: "Example University", credential: "BSc", year: "2021" }],
  preferences: { targetTitles: ["Data Analyst"], employmentTypes: [], minSalary: null },
};

describe("profile store", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-profile-"));
    process.chdir(testDir);
  });

  afterEach(() => {
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("round-trips the profile, preserves evidence ids, and normalizes skills", () => {
    saveProfile(profile);

    expect(getProfile()).toEqual({ ...profile, skills: ["python", "sql"] });
  });

  it("rejects a profile without a name", () => {
    expect(() => saveProfile({ ...profile, name: "" })).toThrow();
  });

  it("rejects duplicate evidence ids", () => {
    expect(() =>
      saveProfile({
        ...profile,
        projects: [{ ...profile.projects[0], bullets: [{ id: "evidence-1", text: "Duplicate id." }] }],
      }),
    ).toThrow();
  });
});

describe("htmlToText", () => {
  it("strips markup and hidden content, decodes entities, and collapses whitespace", () => {
    expect(htmlToText("<p>Build&nbsp;tools &amp; reports</p><script>ignore this</script><style>.x{}</style><b>it's&#32;ready</b>"))
      .toBe("Build tools & reports it's ready");
  });
});
