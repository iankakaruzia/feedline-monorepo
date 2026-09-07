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

/** What a single feed did, in the vocabulary a reader is shown. */
export type RefreshFeedResult =
  | { feedId: string; outcome: "updated"; newItemCount: number }
  | { feedId: string; outcome: "unchanged" }
  | { feedId: string; outcome: "in_progress" }
  | { feedId: string; outcome: "busy" }
  | {
      feedId: string;
      outcome: "failed";
      errorCategory: string;
      permanent: boolean;
    };

type FeedRun = { result: RefreshFeedResult; persisted: boolean };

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
  const runs = await mapWithConcurrency(
    claimed,
    deps.concurrency ?? 4,
    (feed) => processFeed(feed, deps),
  );
  // A feed that was asked for but not claimed is being fetched by someone else:
  // the caller marks feeds due immediately before running, so a live lease is
  // the only thing that can hold one back.
  const claimedIds = new Set(claimed.map((feed) => feed.id));
  const unclaimed: RefreshFeedResult[] = (deps.feedIds ?? [])
    .filter((feedId) => !claimedIds.has(feedId))
    .map((feedId) => ({ feedId, outcome: "in_progress" }));
  return {
    claimed: claimed.length,
    completed: runs.filter((run) => run.persisted).length,
    failed: runs.filter((run) => !run.persisted).length,
    results: [...runs.map((run) => run.result), ...unclaimed],
  };
}

async function processFeed(
  feed: ClaimedFeed,
  deps: RefreshJobDependencies,
): Promise<FeedRun> {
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
    return {
      result: {
        feedId: feed.id,
        outcome: "failed",
        errorCategory: "network",
        permanent: false,
      },
      persisted: false,
    };
  } finally {
    if (renewal) clearInterval(renewal);
  }
}

/** A lease lost mid-flight means another run owns this feed now. */
function leaseLostRun(feedId: string): FeedRun {
  return { result: { feedId, outcome: "in_progress" }, persisted: false };
}

/**
 * A rejected write means the lease moved on between the fetch and the save, so
 * whatever this run saw is no longer its to report.
 */
function settle(
  result: RefreshFeedResult,
  persisted: boolean | undefined,
): FeedRun {
  return persisted === false
    ? leaseLostRun(result.feedId)
    : { result, persisted: true };
}

async function processFeedWithLease(
  feed: ClaimedFeed,
  deps: RefreshJobDependencies,
  leaseLost: () => boolean,
): Promise<FeedRun> {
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

  if (leaseLost()) return leaseLostRun(feed.id);
  const demand = await deps.repository.getRefreshDemand(feed.id);
  if (result.kind === "not_modified") {
    if (leaseLost()) return leaseLostRun(feed.id);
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
    return settle({ feedId: feed.id, outcome: "unchanged" }, persisted);
  }

  try {
    const parsed = (deps.parse ?? parseFeed)(result.body, {
      sourceUrl: result.finalUrl,
    });
    const ownerId = await deps.repository.findOwner(feed.id);
    if (!ownerId || !deps.ingest) throw new Error("Feed has no ingest owner");
    const counts = await deps.ingest(ownerId, feed.id, result.finalUrl, parsed);
    if (leaseLost()) return leaseLostRun(feed.id);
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
    // Nothing inserted is a fetch that changed nothing the reader can see;
    // saying "updated" there would promise articles that are not arriving.
    return settle(
      counts.insertedCount > 0
        ? {
            feedId: feed.id,
            outcome: "updated",
            newItemCount: counts.insertedCount,
          }
        : { feedId: feed.id, outcome: "unchanged" },
      persisted,
    );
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
): Promise<FeedRun> {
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
  // Being turned away by the fetch gateway is not the feed being broken, and
  // the two deserve different words.
  return settle(
    code === "rate_limited"
      ? { feedId: feed.id, outcome: "busy" }
      : {
          feedId: feed.id,
          outcome: "failed",
          errorCategory: code,
          permanent: failureClass === "permanent",
        },
    persisted,
  );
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
