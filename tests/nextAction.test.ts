import { describe, expect, it } from "vitest";
import { nextAction } from "../src/lib/applications";

describe("nextAction", () => {
  it("suggests the next useful step for each overview state", () => {
    expect(nextAction({ hasProfile: false, jobs: 0, saved: 0, savedUnanalyzed: 0 })).toBe("Create your profile");
    expect(nextAction({ hasProfile: true, jobs: 0, saved: 0, savedUnanalyzed: 0 })).toBe("Pull jobs");
    expect(nextAction({ hasProfile: true, jobs: 5, saved: 0, savedUnanalyzed: 0 })).toBe("Review new jobs");
    expect(nextAction({ hasProfile: true, jobs: 5, saved: 2, savedUnanalyzed: 1 })).toBe("Analyze saved jobs");
    expect(nextAction({ hasProfile: true, jobs: 5, saved: 2, savedUnanalyzed: 0 })).toBe("Check weekly review");
  });
});
