import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDB } from "../src/lib/db";
import { GET, PUT } from "../src/app/api/profile/route";

const validProfile = {
  name: "Alex Tan",
  email: "",
  phone: "",
  links: [],
  summary: "",
  skills: [],
  experiences: [],
  projects: [],
  education: [],
  preferences: { targetTitles: [], employmentTypes: [], minSalary: null },
};

describe("profile API", () => {
  let originalCwd: string;
  let testDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testDir = mkdtempSync(join(tmpdir(), "hanta-profile-api-"));
    process.chdir(testDir);
  });

  afterEach(() => {
    getDB().close();
    process.chdir(originalCwd);
    rmSync(testDir, { recursive: true, force: true });
  });

  it("returns an empty profile then persists a valid PUT", async () => {
    expect(await (await GET()).json()).toEqual({ profile: null });

    const response = await PUT(new Request("http://localhost/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validProfile),
    }));

    expect(response.status).toBe(200);
    expect(await (await GET()).json()).toEqual({ profile: validProfile });
  });

  it("uses profile revisions to reject a stale save from another tab", async () => {
    const initial = await GET();
    const first = await PUT(new Request("http://localhost/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json", "if-match": initial.headers.get("etag")! },
      body: JSON.stringify({ ...validProfile, name: "First tab" }),
    }));
    const stale = await PUT(new Request("http://localhost/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json", "if-match": initial.headers.get("etag")! },
      body: JSON.stringify({ ...validProfile, name: "Second tab" }),
    }));

    expect(initial.headers.get("etag")).toBe("\"0\"");
    expect(first.status).toBe(200);
    expect(first.headers.get("etag")).toBe("\"1\"");
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: "Profile changed in another tab. Reload it before saving again." });
    expect(await (await GET()).json()).toEqual({ profile: { ...validProfile, name: "First tab" } });
  });

  it("returns the first validation issue with a 400 response", async () => {
    const response = await PUT(new Request("http://localhost/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...validProfile, name: "" }),
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
  });

  it("returns 400 for malformed JSON", async () => {
    const response = await PUT(new Request("http://localhost/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "{",
    }));

    expect(response.status).toBe(400);
  });
});
