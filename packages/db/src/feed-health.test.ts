import { describe, expect, it } from "vitest";

import { deriveFeedHealth } from "./feed-health";

describe("feed health", () => {
  it("marks a successful feed stale after 30 days", () => {
    expect(
      deriveFeedHealth({
        storedHealth: "active",
        lastSuccessfulFetchAt: new Date("2026-07-25T00:00:00.000Z"),
        now: new Date("2026-08-25T00:00:00.000Z"),
      }),
    ).toBe("stale");
  });

  it("keeps a current failure in error state even with a prior success", () => {
    expect(
      deriveFeedHealth({
        storedHealth: "error",
        lastSuccessfulFetchAt: new Date("2026-08-24T00:00:00.000Z"),
        now: new Date("2026-08-25T00:00:00.000Z"),
      }),
    ).toBe("error");
  });
});
