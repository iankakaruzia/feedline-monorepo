import { describe, expect, it } from "vitest";

import { describeFeedFailure } from "./failure-copy";

const now = new Date("2026-09-10T12:00:00.000Z");

function failure(
  errorCategory: string | null,
  httpStatus: number | null = null,
  overrides: Partial<Parameters<typeof describeFeedFailure>[0]> = {},
) {
  return describeFeedFailure({
    errorCategory,
    httpStatus,
    permanent: false,
    nextRetryAt: null,
    now,
    ...overrides,
  });
}

describe("describeFeedFailure", () => {
  it.each([
    ["timeout", null, "Timed out", "didn't answer in time"],
    ["network", null, "Couldn't connect", "couldn't reach the feed's server"],
    ["not_found", 404, "Not found (404)", "may have moved or shut down"],
    ["not_found", 410, "Gone (410)", "has been removed"],
    ["server_error", 503, "Server error (503)", "reported an error"],
    ["server_error", null, "Server error", "reported an error"],
    ["http_status", 429, "Rate limited (429)", "asked Feedline to slow down"],
    ["http_status", 403, "Access denied (403)", "refusing Feedline's requests"],
    ["http_status", 401, "Access denied (401)", "refusing Feedline's requests"],
    ["http_status", 418, "Unexpected response (HTTP 418)", "couldn't use"],
    ["rate_limited", null, "Feedline was busy", "too many feeds"],
    ["malformed_feed", 200, "Unreadable feed", "as RSS or Atom"],
    ["blocked_address", null, "Blocked address", "private or local network"],
    ["invalid_url", null, "Invalid address", "isn't a valid web address"],
    ["redirect_policy", 302, "Unsafe redirect", "won't follow"],
    ["redirect_limit", 301, "Too many redirects", "redirected too many times"],
    ["response_too_large", 200, "Too large", "size limit"],
    [null, null, "Couldn't refresh", "last check of this feed failed"],
    [
      "something_new",
      null,
      "Couldn't refresh",
      "last check of this feed failed",
    ],
  ])(
    "names %s (HTTP %s) in plain language",
    (category, status, label, detail) => {
      const description = failure(category, status);
      expect(description.label).toBe(label);
      expect(description.detail).toContain(detail);
    },
  );

  it("takes its kind from the permanence the server recorded", () => {
    expect(failure("timeout").kind).toBe("temporary");
    expect(
      failure("not_found", 404, {
        permanent: true,
        nextRetryAt: new Date("2026-09-11T12:00:00.000Z"),
      }).kind,
    ).toBe("permanent");
  });

  describe("what happens next", () => {
    it("gives the time of a scheduled retry", () => {
      expect(
        failure("timeout", null, {
          nextRetryAt: new Date("2026-09-10T12:20:00.000Z"),
        }).next,
      ).toBe("Feedline will try again in 20 minutes.");
      expect(
        failure("server_error", 503, {
          nextRetryAt: new Date("2026-09-10T15:00:00.000Z"),
        }).next,
      ).toBe("Feedline will try again in 3 hours.");
    });

    it("accepts the ISO string a JSON transport delivers", () => {
      expect(
        failure("timeout", null, {
          nextRetryAt: "2026-09-10T12:01:00.000Z",
        }).next,
      ).toBe("Feedline will try again in 1 minute.");
    });

    it("says shortly once the retry time has passed", () => {
      expect(
        failure("timeout", null, {
          nextRetryAt: new Date("2026-09-10T11:59:00.000Z"),
        }).next,
      ).toBe("Feedline will try again shortly.");
    });

    it("promises nothing when no automatic check is scheduled", () => {
      expect(failure("timeout").next).toBe(
        "Automatic checks are off for this feed. Refresh to try again.",
      );
      expect(failure("not_found", 404, { permanent: true }).next).toBe(
        "Automatic checks are off for this feed. Refresh to try again.",
      );
    });

    it("tells a permanent failure it will be checked daily", () => {
      expect(
        failure("not_found", 404, {
          permanent: true,
          nextRetryAt: new Date("2026-09-11T12:00:00.000Z"),
        }).next,
      ).toBe("Feedline will check again tomorrow, in case it comes back.");
    });
  });
});
