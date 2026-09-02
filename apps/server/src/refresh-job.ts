import {
  calculateRetryAt,
  classifyFetchFailure,
  type FeedFetchResult,
  type FetchFailureCode,
  getRefreshDemand,
  parseFeed,
} from "@feedline-monorepo/feed-ingestion";

type ClaimedFeed = {
  id: string;
  canonicalUrl: string;
  leaseToken: string;
  etag: string | null;
  lastModified: string | null;
  failureCount: number;
};

type Repository = {
  claimDueFeeds(input: {
    now: Date;
    limit: number;
    leaseMs: number;
    feedIds?: string[];
  }): Promise<ClaimedFeed[]>;
  findOwner(feedId: string): Promise<string | null>;
  getRefreshDemand(feedId: string): Promise<number | null>;
  recordAttempt(input: Record<string, unknown>): Promise<unknown>;
  complete(input: Record<string, unknown>): Promise<boolean | undefined>;
  renewLease?(input: {
    feedId: string;
    leaseToken: string;
    expiresAt: Date;
  }): Promise<boolean>;
};

export type RefreshJobDependencies = {
  repository: Repository;
  gateway: {
    fetch(input: {
      url: string;
      etag?: string | null;
      lastModified?: string | null;
    }): Promise<FeedFetchResult>;
  };
  parse?: typeof parseFeed;
  ingest?: (
    ownerId: string,
    feedId: string,
    sourceUrl: string,
    parsed: unknown,
  ) => Promise<{
    parsedCount: number;
    insertedCount: number;
    updatedCount: number;
  }>;
  now?: () => Date;
  random?: () => number;
  batchSize?: number;
  concurrency?: number;
  leaseMs?: number;
  feedIds?: string[];
  onError?: (error: unknown, feedId: string, correlationId: string) => void;
};

export async function runRefreshJob(deps: RefreshJobDependencies) {
  const now = deps.now ?? (() => new Date());
  const claimed = await deps.repository.claimDueFeeds({
    now: now(),
    limit: deps.batchSize ?? 25,
    leaseMs: deps.leaseMs ?? 60_000,
    feedIds: deps.feedIds,
  });
  const results = await mapWithConcurrency(
    claimed,
    deps.concurrency ?? 4,
    (feed) => processFeed(feed, deps),
  );
  return {
    claimed: claimed.length,
    completed: results.filter(Boolean).length,
    failed: results.filter((value) => !value).length,
  };
}

async function processFeed(
  feed: ClaimedFeed,
  deps: RefreshJobDependencies,
): Promise<boolean> {
  let leaseLost = false;
  const renewal = deps.repository.renewLease
    ? setInterval(
        () => {
          const renewalResult = deps.repository.renewLease?.({
            feedId: feed.id,
            leaseToken: feed.leaseToken,
            expiresAt: new Date(
              (deps.now ?? (() => new Date()))().getTime() +
                (deps.leaseMs ?? 60_000),
            ),
          });
          void renewalResult
            ?.then((valid) => {
              if (!valid) leaseLost = true;
            })
            .catch((error: unknown) => {
              deps.onError?.(
                sanitizeRefreshError(error),
                feed.id,
                "lease-renewal",
              );
              leaseLost = true;
            });
        },
        Math.max(1_000, Math.floor((deps.leaseMs ?? 60_000) / 2)),
      )
    : undefined;
  try {
    return await processFeedWithLease(feed, deps, () => leaseLost);
  } catch (error) {
    deps.onError?.(sanitizeRefreshError(error), feed.id, "refresh");
    return false;
  } finally {
    if (renewal) clearInterval(renewal);
  }
}

async function processFeedWithLease(
  feed: ClaimedFeed,
  deps: RefreshJobDependencies,
  leaseLost: () => boolean,
): Promise<boolean> {
  const startedAt = (deps.now ?? (() => new Date()))();
  const correlationId = crypto.randomUUID();
  let result: FeedFetchResult;
  try {
    result = await deps.gateway.fetch({
      url: feed.canonicalUrl,
      etag: feed.etag,
      lastModified: feed.lastModified,
    });
  } catch (error) {
    deps.onError?.(sanitizeRefreshError(error), feed.id, correlationId);
    return finishFailure(feed, deps, startedAt, correlationId, "network");
  }

  if (!result.ok) {
    return finishFailure(
      feed,
      deps,
      startedAt,
      correlationId,
      result.code,
      result,
    );
  }

  if (leaseLost()) return false;
  const demand = await deps.repository.getRefreshDemand(feed.id);
  if (result.kind === "not_modified") {
    if (leaseLost()) return false;
    const finishedAt = (deps.now ?? (() => new Date()))();
    const nextFetchAt =
      demand === null ? null : new Date(finishedAt.getTime() + demand * 1000);
    await deps.repository.recordAttempt({
      feedId: feed.id,
      correlationId,
      startedAt,
      finishedAt,
      outcome: "not_modified",
      httpStatus: 304,
      durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
      retryAt: null,
      nextFetchAt,
    });
    const persisted = await deps.repository.complete({
      feedId: feed.id,
      leaseToken: feed.leaseToken,
      now: finishedAt,
      nextFetchAt,
      retryAt: null,
      etag: result.etag ?? feed.etag,
      lastModified: result.lastModified ?? feed.lastModified,
      canonicalUrl: result.canonicalUrl ?? undefined,
      lastSuccessfulFetchAt: finishedAt,
      health: "active",
      failureCount: 0,
      likelyPermanentFailureAt: null,
    });
    return persisted !== false;
  }

  try {
    const parsed = (deps.parse ?? parseFeed)(result.body, {
      sourceUrl: result.finalUrl,
    });
    const ownerId = await deps.repository.findOwner(feed.id);
    if (!ownerId || !deps.ingest) throw new Error("Feed has no ingest owner");
    const counts = await deps.ingest(ownerId, feed.id, result.finalUrl, parsed);
    if (leaseLost()) return false;
    const finishedAt = (deps.now ?? (() => new Date()))();
    const nextFetchAt =
      demand === null ? null : new Date(finishedAt.getTime() + demand * 1000);
    await deps.repository.recordAttempt({
      feedId: feed.id,
      correlationId,
      startedAt,
      finishedAt,
      outcome: "success",
      httpStatus: result.status,
      durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
      responseBytes: result.body.byteLength,
      ...counts,
      retryAt: null,
      nextFetchAt,
    });
    const persisted = await deps.repository.complete({
      feedId: feed.id,
      leaseToken: feed.leaseToken,
      now: finishedAt,
      nextFetchAt,
      retryAt: null,
      etag: result.etag ?? feed.etag,
      lastModified: result.lastModified ?? feed.lastModified,
      canonicalUrl: result.canonicalUrl ?? undefined,
      lastSuccessfulFetchAt: finishedAt,
      health: "active",
      failureCount: 0,
      likelyPermanentFailureAt: null,
    });
    return persisted !== false;
  } catch (error) {
    deps.onError?.(sanitizeRefreshError(error), feed.id, correlationId);
    return finishFailure(
      feed,
      deps,
      startedAt,
      correlationId,
      "malformed_feed",
      result,
    );
  }
}

async function finishFailure(
  feed: ClaimedFeed,
  deps: RefreshJobDependencies,
  startedAt: Date,
  correlationId: string,
  code: FetchFailureCode | "malformed_feed",
  result?: { status?: number; retryAfterMs?: number | null },
): Promise<boolean> {
  const failureClass =
    code === "malformed_feed"
      ? "retryable"
      : classifyFetchFailure({ code, status: result?.status });
  const failureCount = feed.failureCount + 1;
  const retryAt = calculateRetryAt({
    now: startedAt,
    failureCount,
    retryAfterMs: result?.retryAfterMs ?? undefined,
    permanent: failureClass === "permanent",
    random: deps.random,
  });
  const nextFetchAt = failureClass === "permanent" ? retryAt : null;
  const finishedAt = (deps.now ?? (() => new Date()))();
  await deps.repository.recordAttempt({
    feedId: feed.id,
    correlationId,
    startedAt,
    finishedAt,
    outcome:
      failureClass === "permanent" ? "permanent_error" : "retryable_error",
    httpStatus: result?.status ?? null,
    durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
    retryAt,
    nextFetchAt,
    errorCategory: code,
  });
  const persisted = await deps.repository.complete({
    feedId: feed.id,
    leaseToken: feed.leaseToken,
    now: finishedAt,
    nextFetchAt,
    retryAt,
    health: "error",
    failureCount,
    likelyPermanentFailureAt: failureClass === "permanent" ? startedAt : null,
  });
  return persisted !== false;
}

export { getRefreshDemand };

export function sanitizeRefreshError(error: unknown): Error {
  const kind = error instanceof Error ? error.constructor.name : typeof error;
  return new Error(`Feed refresh failed (${kind})`);
}

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  operation: (value: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex++;
      const value = values[index];
      if (value !== undefined) results[index] = await operation(value);
    }
  }
  await Promise.all(
    Array.from(
      { length: Math.max(1, Math.min(concurrency, values.length)) },
      worker,
    ),
  );
  return results;
}
