import { describe, expect, it } from "vitest";
import { resumeLinkAttributes } from "../src/lib/resumeLink";

describe("tailored resume navigation", () => {
  it("uses the same tab instead of opening a separate print context", () => {
    expect(resumeLinkAttributes("demo-job-04")).toEqual({ href: "/jobs/demo-job-04/resume" });
  });
});
