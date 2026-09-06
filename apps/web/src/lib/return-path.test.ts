import { describe, expect, it } from "vitest";

import { buildCurrentReturnPath, getSafeReturnPath } from "./return-path";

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

describe("buildCurrentReturnPath", () => {
  it("preserves the current pathname and search text", () => {
    expect(
      buildCurrentReturnPath({ pathname: "/search", searchStr: "?q=react" }),
    ).toBe("/search?q=react");
  });

  it("falls back to the dashboard for an unsafe pathname", () => {
    expect(
      buildCurrentReturnPath({ pathname: "//evil.example", searchStr: "" }),
    ).toBe("/dashboard");
  });
});
