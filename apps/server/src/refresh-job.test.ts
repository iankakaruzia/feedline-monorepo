import { describe, expect, it } from "vitest";

import { runRefreshJob, sanitizeRefreshError } from "./refresh-job";

describe("refresh job", () => {
  it("ingests changed content and records counts", async () => {
    const completed: unknown[] = [];
    const attempts: unknown[] = [];
    const result = await runRefreshJob({
      now: () => new Date("2026-08-24T00:00:00.000Z"),
      random: () => 0.5,
      repository: {
        claimDueFeeds: async () => [
          {
            id: "feed-1",
            canonicalUrl: "https://example.test/feed.xml",
            leaseToken: "lease-1",
            etag: "old",
            lastModified: null,
            failureCount: 0,
          },
        ],
        findOwner: async () => "owner-1",
        getRefreshDemand: async () => 900,
        recordAttempt: async (input) => void attempts.push(input),
        complete: async (input) => void completed.push(input),
      },
      gateway: {
        fetch: async () => ({
          ok: true,
          kind: "content",
          status: 200,
          finalUrl: "https://example.test/feed.xml",
          canonicalUrl: null,
          body: new Uint8Array([1]),
          contentType: "application/rss+xml",
          etag: "new",
          lastModified: "yesterday",
          retryAfterMs: null,
        }),
      },
      parse: (() => ({ entries: [{ id: 1 }] })) as never,
      ingest: async () => ({
        parsedCount: 1,
        insertedCount: 1,
        updatedCount: 0,
      }),
    });

    expect(result).toEqual({ claimed: 1, completed: 1, failed: 0 });
    expect(attempts[0]).toMatchObject({
      outcome: "success",
      parsedCount: 1,
      responseBytes: 1,
      retryAt: null,
      nextFetchAt: expect.any(Date),
      startedAt: expect.any(Date),
      finishedAt: expect.any(Date),
      durationMs: expect.any(Number),
    });
    expect(completed[0]).toMatchObject({
      feedId: "feed-1",
      etag: "new",
      failureCount: 0,
      likelyPermanentFailureAt: null,
    });
  });

  it("treats 304 as a successful refresh without parsing", async () => {
    let parsed = false;
    const attempts: unknown[] = [];
    const result = await runRefreshJob({
      now: () => new Date("2026-08-24T00:00:00.000Z"),
      repository: {
        claimDueFeeds: async () => [
          {
            id: "feed-1",
            canonicalUrl: "https://example.test/feed.xml",
            leaseToken: "lease-1",
            etag: "old",
            lastModified: null,
            failureCount: 0,
          },
        ],
        findOwner: async () => "owner-1",
        getRefreshDemand: async () => 1800,
        recordAttempt: async (input) => void attempts.push(input),
        complete: async () => true,
      },
      gateway: {
        fetch: async () => ({
          ok: true,
          kind: "not_modified",
          status: 304 as const,
          finalUrl: "https://example.test/feed.xml",
          canonicalUrl: null,
          etag: "old",
          lastModified: null,
        }),
      },
      parse: (() => {
        parsed = true;
        return { entries: [] };
      }) as never,
      ingest: async () => ({
        parsedCount: 0,
        insertedCount: 0,
        updatedCount: 0,
      }),
    });

    expect(result).toMatchObject({ claimed: 1, completed: 1 });
    expect(parsed).toBe(false);
    expect(attempts[0]).toMatchObject({
      outcome: "not_modified",
      httpStatus: 304,
    });
  });

  it("does not exceed the configured job concurrency", async () => {
    let active = 0;
    let peak = 0;
    const feeds = Array.from({ length: 4 }, (_, index) => ({
      id: `feed-${index}`,
      canonicalUrl: `https://example.test/${index}.xml`,
      leaseToken: `lease-${index}`,
      etag: null,
      lastModified: null,
      failureCount: 0,
    }));
    await runRefreshJob({
      concurrency: 2,
      repository: {
        claimDueFeeds: async () => feeds,
        findOwner: async () => "owner-1",
        getRefreshDemand: async () => null,
        recordAttempt: async () => undefined,
        complete: async () => true,
      },
      gateway: {
        fetch: async () => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 1));
          active -= 1;
          return {
            ok: true,
            kind: "not_modified" as const,
            status: 304 as const,
            finalUrl: "https://example.test/feed.xml",
            canonicalUrl: null,
            etag: null,
            lastModified: null,
          };
        },
      },
    });
    expect(peak).toBe(2);
  });

  it("records timeout failures as retryable attempts", async () => {
    const attempts: Record<string, unknown>[] = [];
    const completed: Record<string, unknown>[] = [];
    await runRefreshJob({
      repository: {
        claimDueFeeds: async () => [
          {
            id: "feed-1",
            canonicalUrl: "https://example.test/feed.xml",
            leaseToken: "lease-1",
            etag: null,
            lastModified: null,
            failureCount: 0,
          },
        ],
        findOwner: async () => "owner-1",
        getRefreshDemand: async () => 900,
        recordAttempt: async (input) => void attempts.push(input),
        complete: async (input) => void completed.push(input),
      },
      gateway: {
        fetch: async () => ({
          ok: false as const,
          code: "timeout" as const,
          url: "https://example.test/feed.xml",
        }),
      },
    });
    expect(attempts[0]).toMatchObject({
      outcome: "retryable_error",
      errorCategory: "timeout",
    });
    expect(completed[0]).toMatchObject({
      health: "error",
      failureCount: 1,
      likelyPermanentFailureAt: null,
    });
  });

  it("backs off permanent 404 failures for a full day", async () => {
    const completed: Record<string, unknown>[] = [];
    const now = new Date("2026-08-24T00:00:00.000Z");
    await runRefreshJob({
      now: () => now,
      repository: {
        claimDueFeeds: async () => [
          {
            id: "feed-1",
            canonicalUrl: "https://example.test/feed.xml",
            leaseToken: "lease-1",
            etag: null,
            lastModified: null,
            failureCount: 0,
          },
        ],
        findOwner: async () => "owner-1",
        getRefreshDemand: async () => 900,
        recordAttempt: async () => undefined,
        complete: async (input) => void completed.push(input),
      },
      gateway: {
        fetch: async () => ({
          ok: false as const,
          code: "not_found" as const,
          status: 404,
          url: "https://example.test/feed.xml",
        }),
      },
    });
    expect(completed[0]).toMatchObject({
      health: "error",
      likelyPermanentFailureAt: now,
    });
    const completion = completed[0];
    if (!completion) throw new Error("Expected completion");
    expect((completion.nextFetchAt as Date).getTime()).toBe(
      now.getTime() + 86_400_000,
    );
  });

  it("sanitizes exception details before reporting them", () => {
    const safe = sanitizeRefreshError(
      new Error("token=secret https://private.example/article"),
    );
    expect(safe.message).toBe("Feed refresh failed (Error)");
    expect(safe.message).not.toContain("secret");
    expect(safe.message).not.toContain("private.example");
  });

  it("coalesces concurrent dispatcher claims", async () => {
    let claims = 0;
    const repository = {
      claimDueFeeds: async () => {
        claims += 1;
        return claims === 1
          ? [
              {
                id: "feed-1",
                canonicalUrl: "https://example.test/feed.xml",
                leaseToken: "lease-1",
                etag: null,
                lastModified: null,
                failureCount: 0,
              },
            ]
          : [];
      },
      findOwner: async () => "owner-1",
      getRefreshDemand: async () => null,
      recordAttempt: async () => undefined,
      complete: async () => true,
    };
    const gateway = {
      fetch: async () => ({
        ok: true as const,
        kind: "not_modified" as const,
        status: 304 as const,
        finalUrl: "https://example.test/feed.xml",
        canonicalUrl: null,
        etag: null,
        lastModified: null,
      }),
    };
    const results = await Promise.all([
      runRefreshJob({ repository, gateway }),
      runRefreshJob({ repository, gateway }),
    ]);
    expect(results.map((result) => result.completed)).toEqual([1, 0]);
  });

  it("passes an optional feed scope to the repository claim", async () => {
    const claims: unknown[] = [];
    await runRefreshJob({
      feedIds: ["feed-1", "feed-2"],
      repository: {
        claimDueFeeds: async (input) => {
          claims.push(input);
          return [];
        },
        findOwner: async () => null,
        getRefreshDemand: async () => null,
        recordAttempt: async () => undefined,
        complete: async () => true,
      },
      gateway: {
        fetch: async () => {
          throw new Error("not called");
        },
      },
    });

    expect(claims[0]).toMatchObject({ feedIds: ["feed-1", "feed-2"] });
  });

  it("reports a lost completion lease as a failed feed", async () => {
    const result = await runRefreshJob({
      repository: {
        claimDueFeeds: async () => [
          {
            id: "feed-1",
            canonicalUrl: "https://example.test/feed.xml",
            leaseToken: "lease-1",
            etag: null,
            lastModified: null,
            failureCount: 0,
          },
        ],
        findOwner: async () => "owner-1",
        getRefreshDemand: async () => null,
        recordAttempt: async () => undefined,
        complete: async () => false,
      },
      gateway: {
        fetch: async () => ({
          ok: true as const,
          kind: "not_modified" as const,
          status: 304 as const,
          finalUrl: "https://example.test/feed.xml",
          canonicalUrl: null,
          etag: null,
          lastModified: null,
        }),
      },
    });
    expect(result).toMatchObject({ claimed: 1, completed: 0, failed: 1 });
  });

  it("isolates an attempt persistence failure from another feed", async () => {
    const feeds = [0, 1].map((index) => ({
      id: `feed-${index}`,
      canonicalUrl: `https://example.test/${index}.xml`,
      leaseToken: `lease-${index}`,
      etag: null,
      lastModified: null,
      failureCount: 0,
    }));
    let attempt = 0;
    const result = await runRefreshJob({
      concurrency: 2,
      repository: {
        claimDueFeeds: async () => feeds,
        findOwner: async () => "owner-1",
        getRefreshDemand: async () => null,
        recordAttempt: async () => {
          attempt += 1;
          if (attempt === 1) throw new Error("database unavailable");
        },
        complete: async () => true,
      },
      gateway: {
        fetch: async () => ({
          ok: true as const,
          kind: "not_modified" as const,
          status: 304 as const,
          finalUrl: "https://example.test/feed.xml",
          canonicalUrl: null,
          etag: null,
          lastModified: null,
        }),
      },
    });
    expect(result).toMatchObject({ claimed: 2, completed: 1, failed: 1 });
  });
});
