import { describe, expect, it } from "vitest";

import { getSafeReturnPath } from "./return-path";

describe("getSafeReturnPath", () => {
  it("returns a safe path unchanged", () => {
    expect(getSafeReturnPath("/dashboard?tab=saved")).toBe(
      "/dashboard?tab=saved",
    );
  });

  it("falls back to the dashboard for an unsafe path", () => {
    expect(getSafeReturnPath("https://attacker.example")).toBe("/dashboard");
  });
});
