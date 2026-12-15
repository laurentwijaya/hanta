import { describe, expect, it } from "vitest";
import { crossOriginRejection } from "../src/lib/requestOrigin";

describe("cross-origin request guard", () => {
  const url = "http://127.0.0.1:3000/api/profile";

  it("allows same-origin and non-browser-local requests", () => {
    expect(crossOriginRejection(new Request(url, { method: "PUT" }))).toBeNull();
    expect(crossOriginRejection(new Request(url, { method: "PUT", headers: { origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-origin" } }))).toBeNull();
  });

  it("rejects cross-origin and opaque origins", () => {
    for (const origin of ["https://evil.example", "null", "http://127.0.0.1:4000"]) {
      const response = crossOriginRejection(new Request(url, { method: "PUT", headers: { origin } }));
      expect(response?.status).toBe(403);
    }
  });

  it("rejects cross-site browser requests even without an origin header", () => {
    const response = crossOriginRejection(new Request(url, { method: "POST", headers: { "sec-fetch-site": "cross-site" } }));
    expect(response?.status).toBe(403);
  });
});
