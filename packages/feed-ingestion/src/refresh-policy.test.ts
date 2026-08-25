import { describe, expect, it } from "vitest";

import {
  calculateRetryAt,
  classifyFetchFailure,
  getRefreshDemand,
} from "./refresh-policy";

describe("refresh policy", () => {
  it("uses the shortest automatic subscription interval", () => {
    expect(getRefreshDemand([0, 3600, 900])).toBe(900);
    expect(getRefreshDemand([0, 0])).toBeNull();
  });

  it("classifies temporary and permanent failures", () => {
    expect(classifyFetchFailure({ code: "timeout" })).toBe("retryable");
    expect(classifyFetchFailure({ code: "server_error", status: 503 })).toBe(
      "retryable",
    );
    expect(classifyFetchFailure({ code: "not_found", status: 404 })).toBe(
      "permanent",
    );
    expect(classifyFetchFailure({ code: "blocked_address" })).toBe("permanent");
  });

  it("bounds exponential retry delay and honors Retry-After", () => {
    const now = new Date("2026-08-24T00:00:00.000Z");
    expect(
      calculateRetryAt({
        now,
        failureCount: 3,
        retryAfterMs: 5 * 60 * 1000,
        random: () => 0.5,
      }),
    ).toEqual(new Date("2026-08-24T00:05:00.000Z"));
    expect(
      calculateRetryAt({
        now,
        failureCount: 20,
        random: () => 1,
      }).getTime(),
    ).toBeLessThanOrEqual(now.getTime() + 24 * 60 * 60 * 1000);
    expect(
      calculateRetryAt({ now, failureCount: 1, permanent: true }).getTime(),
    ).toBe(now.getTime() + 24 * 60 * 60 * 1000);
  });
});
