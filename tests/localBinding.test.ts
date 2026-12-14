import { describe, expect, it } from "vitest";
import packageJson from "../package.json";

describe("local server scripts", () => {
  it("binds the app to loopback by default", () => {
    expect(packageJson.scripts.dev).toContain("--hostname 127.0.0.1");
    expect(packageJson.scripts.start).toContain("--hostname 127.0.0.1");
  });
});
