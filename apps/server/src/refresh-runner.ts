import { feedRepository, refreshRepository } from "@feedline-monorepo/db";

import { Sentry } from "./instrument";
import {
  type RefreshFeedResult,
  type RefreshJobDependencies,
  runRefreshJob,
  sanitizeRefreshError,
} from "./refresh-job";

type FeedFetchGateway = RefreshJobDependencies["gateway"];

export type RefreshRun = {
  claimed: number;
  completed: number;
  failed: number;
  results: RefreshFeedResult[];
};

/**
 * Turns a parsed feed into stored items. Every caller — the schedule, guest
 * seeding, and a reader pressing refresh — ingests identically; keeping one
 * copy is what stops them drifting into three deduplication stories.
 */
const ingest: NonNullable<RefreshJobDependencies["ingest"]> = async (
  ownerId,
  _feedId,
  sourceUrl,
  parsed,
) => {
  const feed = parsed as Parameters<
    typeof feedRepository.upsertFeed
  >[0]["parsedFeed"];
  const result = await feedRepository.upsertFeed({
    ownerId,
    sourceUrl,
    parsedFeed: feed,
  });
  return {
    parsedCount: feed.entries.length,
    insertedCount: result.insertedCount,
    updatedCount: result.updatedCount,
  };
};

export function createFeedRefreshRunner(input: {
  gateway: FeedFetchGateway;
  /** Tags captured exceptions so the three triggers stay apart in Sentry. */
  job: string;
}) {
  return async function run(
    options: { feedIds?: string[]; batchSize?: number } = {},
  ): Promise<RefreshRun> {
    return runRefreshJob({
      repository: refreshRepository,
      gateway: input.gateway,
      ingest,
      feedIds: options.feedIds,
      // Naming feeds asks for all of them. A smaller batch would claim a
      // subset and report the rest as "already refreshing", which they are not.
      // A sweep with no named feeds sets its own size at the call site.
      batchSize: options.batchSize ?? options.feedIds?.length,
      onError: (error, feedId, correlationId) => {
        Sentry.withScope((scope) => {
          scope.setTag("job", input.job);
          scope.setTag("feed_id", feedId);
          scope.setTag("correlation_id", correlationId);
          Sentry.captureException(error);
        });
      },
    });
  };
}

export { sanitizeRefreshError };
