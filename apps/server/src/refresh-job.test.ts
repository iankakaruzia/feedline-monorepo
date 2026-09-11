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

    expect(result).toEqual({
      claimed: 1,
      completed: 1,
      failed: 0,
      results: [{ feedId: "feed-1", outcome: "updated", newItemCount: 1 }],
    });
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
    expect(result).toMatchObject({
      claimed: 1,
      completed: 0,
      failed: 1,
      // The write lost the lease race, so this run no longer speaks for the feed.
      results: [{ feedId: "feed-1", outcome: "in_progress" }],
    });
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

describe("refresh job results", () => {
  function claimable(id: string) {
    return {
      id,
      canonicalUrl: `https://example.test/${id}.xml`,
      leaseToken: `lease-${id}`,
      etag: null,
      lastModified: null,
      failureCount: 0,
    };
  }

  function repositoryFor(claimed: ReturnType<typeof claimable>[]) {
    return {
      claimDueFeeds: async () => claimed,
      findOwner: async () => "owner-1",
      getRefreshDemand: async () => 900,
      recordAttempt: async () => undefined,
      complete: async () => true,
    };
  }

  const notModified = {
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

  it("reports an unchanged feed for a 304", async () => {
    const result = await runRefreshJob({
      repository: repositoryFor([claimable("feed-1")]),
      gateway: notModified,
    });

    expect(result.results).toEqual([
      { feedId: "feed-1", outcome: "unchanged" },
    ]);
  });

  it("reports a requested feed that another run already holds", async () => {
    const result = await runRefreshJob({
      // The caller marked both due, so a feed missing from the claim is leased.
      feedIds: ["feed-1", "feed-2"],
      repository: repositoryFor([claimable("feed-1")]),
      gateway: notModified,
    });

    expect(result.results).toEqual([
      { feedId: "feed-1", outcome: "unchanged" },
      { feedId: "feed-2", outcome: "in_progress" },
    ]);
  });

  it("calls a fetch that parsed but added nothing unchanged, not updated", async () => {
    const result = await runRefreshJob({
      repository: repositoryFor([claimable("feed-1")]),
      gateway: {
        fetch: async () => ({
          ok: true as const,
          kind: "content" as const,
          status: 200,
          finalUrl: "https://example.test/feed-1.xml",
          canonicalUrl: null,
          body: new Uint8Array([1]),
          contentType: "application/rss+xml",
          etag: null,
          lastModified: null,
          retryAfterMs: null,
        }),
      },
      parse: (() => ({ entries: [{ id: 1 }] })) as never,
      ingest: async () => ({
        parsedCount: 1,
        insertedCount: 0,
        updatedCount: 1,
      }),
    });

    expect(result.results).toEqual([
      { feedId: "feed-1", outcome: "unchanged" },
    ]);
  });

  // `rate_limited` is our own gateway refusing a slot, never the publisher, and
  // feed.health is shared by every subscriber to that canonical feed.
  it("does not mark a feed broken when our own gateway turned it away", async () => {
    const completed: Record<string, unknown>[] = [];
    const attempts: Record<string, unknown>[] = [];
    const result = await runRefreshJob({
      repository: {
        ...repositoryFor([claimable("feed-1")]),
        recordAttempt: async (input) => void attempts.push(input),
        complete: async (input) => {
          completed.push(input);
          return true;
        },
      },
      gateway: {
        fetch: async () => ({
          ok: false as const,
          code: "rate_limited" as const,
          url: "https://example.test/feed-1.xml",
        }),
      },
    });

    expect(result.results).toEqual([{ feedId: "feed-1", outcome: "busy" }]);
    // Health and the backoff ladder are untouched: nothing was learned.
    expect(completed[0]).not.toHaveProperty("health");
    expect(completed[0]).not.toHaveProperty("failureCount");
    expect(completed[0]).toMatchObject({ retryAt: expect.any(Date) });
    // Still visible to an operator.
    expect(attempts[0]).toMatchObject({ errorCategory: "rate_limited" });
  });

  // A busy gateway must not become a schedule either: the reader was told to
  // try again themselves, and retry_at alone puts the feed back in the sweep.
  it("schedules no busy retry for a manual-only feed", async () => {
    const completed: Record<string, unknown>[] = [];
    await runRefreshJob({
      repository: {
        ...repositoryFor([claimable("feed-1")]),
        getRefreshDemand: async () => null,
        complete: async (input) => {
          completed.push(input);
          return true;
        },
      },
      gateway: {
        fetch: async () => ({
          ok: false as const,
          code: "rate_limited" as const,
          url: "https://example.test/feed-1.xml",
        }),
      },
    });

    expect(completed[0]).toMatchObject({ retryAt: null, nextFetchAt: null });
  });

  // "Manual only" means nothing is fetched unless the reader presses Refresh,
  // and retry_at alone is enough to put a feed back in the scheduled sweep.
  it("schedules no retry for a feed nobody wants fetched automatically", async () => {
    const completed: Record<string, unknown>[] = [];
    await runRefreshJob({
      repository: {
        ...repositoryFor([claimable("feed-1")]),
        getRefreshDemand: async () => null,
        complete: async (input) => {
          completed.push(input);
          return true;
        },
      },
      gateway: {
        fetch: async () => ({
          ok: false as const,
          code: "server_error" as const,
          url: "https://example.test/feed-1.xml",
          status: 500,
        }),
      },
    });

    expect(completed[0]).toMatchObject({
      retryAt: null,
      nextFetchAt: null,
      health: "error",
      failureCount: 1,
    });
  });

  it("reports a permanent failure with the category the reader is shown", async () => {
    const now = new Date("2026-08-24T00:00:00.000Z");
    const result = await runRefreshJob({
      now: () => now,
      repository: repositoryFor([claimable("feed-1")]),
      gateway: {
        fetch: async () => ({
          ok: false as const,
          code: "not_found" as const,
          url: "https://example.test/feed-1.xml",
          status: 404,
        }),
      },
    });

    expect(result.results).toEqual([
      {
        feedId: "feed-1",
        outcome: "failed",
        errorCategory: "not_found",
        httpStatus: 404,
        permanent: true,
        retryAt: new Date("2026-08-25T00:00:00.000Z"),
      },
    ]);
  });

  it("reports no retry time when nobody wants automatic fetches", async () => {
    const result = await runRefreshJob({
      repository: {
        ...repositoryFor([claimable("feed-1")]),
        getRefreshDemand: async () => null,
      },
      gateway: {
        fetch: async () => ({
          ok: false as const,
          code: "timeout" as const,
          url: "https://example.test/feed-1.xml",
        }),
      },
    });

    expect(result.results).toEqual([
      {
        feedId: "feed-1",
        outcome: "failed",
        errorCategory: "timeout",
        httpStatus: null,
        permanent: false,
        retryAt: null,
      },
    ]);
  });

  // A throw here comes from our own bookkeeping, not from the publisher, so it
  // must neither blame the feed nor claim its automatic checks are off.
  it("reports its own failure to record a result as busy, not as the feed failing", async () => {
    const result = await runRefreshJob({
      repository: {
        ...repositoryFor([claimable("feed-1")]),
        recordAttempt: async () => {
          throw new Error("database unavailable");
        },
      },
      gateway: {
        fetch: async () => ({
          ok: false as const,
          code: "timeout" as const,
          url: "https://example.test/feed-1.xml",
        }),
      },
    });

    expect(result.results).toEqual([{ feedId: "feed-1", outcome: "busy" }]);
  });

  it("does not record a failure once another run owns the lease", async () => {
    const attempts: unknown[] = [];
    const completed: unknown[] = [];
    let release!: () => void;
    const fetched = new Promise<void>((settle) => {
      release = settle;
    });
    const result = runRefreshJob({
      leaseMs: 1_000,
      repository: {
        ...repositoryFor([claimable("feed-1")]),
        renewLease: async () => false,
        recordAttempt: async (input) => void attempts.push(input),
        complete: async (input) => void completed.push(input),
      },
      gateway: {
        fetch: async () => {
          await fetched;
          return {
            ok: false as const,
            code: "server_error" as const,
            status: 503,
            url: "https://example.test/feed-1.xml",
          };
        },
      },
    });

    // Let the renewal find the lease gone before the fetch comes back.
    await new Promise((settle) => setTimeout(settle, 1_100));
    release();

    await expect(result).resolves.toMatchObject({
      results: [{ feedId: "feed-1", outcome: "in_progress" }],
    });
    expect(attempts).toEqual([]);
    expect(completed).toEqual([]);
  });

  it("does not report a feed whose failure could not be persisted", async () => {
    const result = await runRefreshJob({
      repository: {
        ...repositoryFor([claimable("feed-1")]),
        complete: async () => false,
      },
      gateway: {
        fetch: async () => ({
          ok: false as const,
          code: "not_found" as const,
          url: "https://example.test/feed-1.xml",
          status: 404,
        }),
      },
    });

    expect(result.results).toEqual([
      { feedId: "feed-1", outcome: "in_progress" },
    ]);
  });
});
