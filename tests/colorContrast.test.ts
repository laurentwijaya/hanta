import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
  const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

describe("text color contrast", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const color = (name: string) => {
    const value = new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, "i").exec(css)?.[1];
    if (!value) throw new Error(`Missing color token: ${name}`);
    return value;
  };

  it("keeps accent and secondary text readable on app surfaces", () => {
    for (const token of ["accent", "secondary"]) {
      for (const surface of ["#ffffff", color("background"), color("muted")]) {
        expect(contrast(color(token), surface), `${token} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
