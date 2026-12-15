import { describe, expect, it } from "vitest";
import { analysisSystemPrompt } from "../src/lib/analyzePrompt";

describe("analysis prompt contract", () => {
  it("specifies every required key, nullable value, and allowed enum", () => {
    expect(analysisSystemPrompt).toContain("Every requirement must include all five keys, even when a value is null.");
    expect(analysisSystemPrompt).toContain('"requirements":[{"text":"...","category":"must_have","quote":null,"label":"unclear","evidenceId":null}]');
    expect(analysisSystemPrompt).toContain('"summary":{"text":"","sourceIds":[]}');
    expect(analysisSystemPrompt).toContain("category exactly must_have, preferred, or responsibility");
    expect(analysisSystemPrompt).toContain("label exactly supported, transferable, unclear, or gap");
  });
});
