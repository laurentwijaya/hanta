import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("local-only page assets", () => {
  it("does not request Google Fonts from the browser", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    const css = readFileSync("src/app/globals.css", "utf8");

    expect(layout).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
    expect(css).toContain("ui-sans-serif, system-ui");
  });
});
