import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

describe("resume print styles", () => {
  it("hides screen-only metadata and keeps the resume paper printable", () => {
    const root = postcss.parse(readFileSync("src/app/globals.css", "utf8"));
    const rules = new Map<string, Record<string, string>>();

    root.walkAtRules("media", (media) => {
      if (media.params !== "print") return;
      media.walkRules((rule) => {
        const declarations = Object.fromEntries(rule.nodes
          ?.filter((node) => node.type === "decl")
          .map((node) => [node.prop, node.value]) ?? []);
        rules.set(rule.selector, declarations);
      });
    });

    const screenOnlyRule = [...rules].find(([selector]) => selector.split(",").map((part) => part.trim()).includes(".resume-screen-only"));

    expect(screenOnlyRule?.[1].display).toBe("none");
    expect(rules.get(".resume-paper")?.display).not.toBe("none");
  });
});
