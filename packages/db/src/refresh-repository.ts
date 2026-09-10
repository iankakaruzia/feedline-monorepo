import {
  DEFAULT_REFRESH_INTERVAL_SECONDS,
  getRefreshDemand as demandFromIntervals,
} from "@feedline-monorepo/feed-ingestion";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { deriveFeedHealth } from "./feed-health";
import { buildItemScopePredicate } from "./item-scope";
import type * as schema from "./schema";
import {
  feed,
  feedFetchAttempt,
  feedItem,
  subscription,
  userPreference,
} from "./schema";

type Database = NodePgDatabase<typeof schema>;

/** Anything that can run raw SQL: the pool, or a transaction the caller owns. */
type Executor = Pick<Database, "execute">;

export type ClaimedFeed = typeof feed.$inferSelect & { leaseToken: string };

export type OwnedFeed = { subscriptionId: string; feedId: string };

export type RefreshScope = {
  categoryId?: string | null;
  feedId?: string | null;
  uncategorized?: true;
};

export function createRefreshRepository(database: Database) {
  return {
    async claimDueFeeds(input: {
      now: Date;
      limit: number;
      leaseMs: number;
      feedIds?: string[];
    }): Promise<ClaimedFeed[]> {
      return database.transaction(async (tx) => {
        const candidates = await tx
          .select()
          .from(feed)
          .where(
            and(
              or(
                lte(feed.nextFetchAt, input.now),
                lte(feed.retryAt, input.now),
              ),
              or(
                isNull(feed.leaseExpiresAt),
                lte(feed.leaseExpiresAt, input.now),
              ),
              input.feedIds?.length
                ? inArray(feed.id, input.feedIds)
                : undefined,
            ),
          )
          .orderBy(
            asc(sql`coalesce(${feed.nextFetchAt}, ${feed.retryAt})`),
            asc(feed.id),
          )
          .limit(input.limit)
          .for("update", { skipLocked: true });

        const claimed: ClaimedFeed[] = [];
        for (const candidate of candidates) {
          const leaseToken = crypto.randomUUID();
          const [updated] = await tx
            .update(feed)
            .set({
              leaseToken,
              leaseExpiresAt: new Date(input.now.getTime() + input.leaseMs),
              updatedAt: input.now,
            })
            .where(eq(feed.id, candidate.id))
            .returning();
          if (updated) claimed.push({ ...updated, leaseToken });
        }
        return claimed;
      });
    },

    /**
     * Marks the owner's copies of these feeds due for an immediate fetch and
     * returns the ones they actually subscribe to. `retryAt` is cleared on
     * purpose: a feed sitting in a 24-hour permanent-failure backoff is exactly
     * the one someone presses refresh on.
     */
    async markFeedsDue(input: {
      ownerId: string;
      feedIds: string[];
      now: Date;
    }): Promise<OwnedFeed[]> {
      if (input.feedIds.length === 0) return [];
      const owned = await database
        .select({
          subscriptionId: subscription.id,
          feedId: subscription.feedId,
        })
        .from(subscription)
        .where(
          and(
            eq(subscription.ownerId, input.ownerId),
            inArray(subscription.feedId, input.feedIds),
          ),
        );
      if (owned.length === 0) return [];
      await database
        .update(feed)
        .set({ nextFetchAt: input.now, retryAt: null, updatedAt: input.now })
        .where(
          and(
            inArray(
              feed.id,
              owned.map((row) => row.feedId),
            ),
            or(
              isNull(feed.leaseExpiresAt),
              lte(feed.leaseExpiresAt, input.now),
            ),
          ),
        );
      return owned;
    },

    async renewLease(input: {
      feedId: string;
      leaseToken: string;
      expiresAt: Date;
    }): Promise<boolean> {
      const [updated] = await database
        .update(feed)
        .set({ leaseExpiresAt: input.expiresAt })
        .where(
          and(eq(feed.id, input.feedId), eq(feed.leaseToken, input.leaseToken)),
        )
        .returning({ id: feed.id });
      return Boolean(updated);
    },

    async findOwner(feedId: string): Promise<string | null> {
      const [row] = await database
        .select({ ownerId: subscription.ownerId })
        .from(subscription)
        .where(eq(subscription.feedId, feedId))
        .limit(1);
      return row?.ownerId ?? null;
    },

    /**
     * Seconds until this feed is next due, or null when nobody wants it
     * fetched automatically. A canonical feed is shared, so demand is the
     * shortest automatic interval among its subscribers. The interval comes
     * from each reader's own preference; a reader who has never opened
     * settings has no row yet and counts as the default.
     */
    async getRefreshDemand(feedId: string): Promise<number | null> {
      const rows = await database
        .select({ refreshInterval: userPreference.refreshInterval })
        .from(subscription)
        .leftJoin(
          userPreference,
          eq(userPreference.ownerId, subscription.ownerId),
        )
        .where(eq(subscription.feedId, feedId));
      return demandFromIntervals(
        rows.map(
          (row) => row.refreshInterval ?? DEFAULT_REFRESH_INTERVAL_SECONDS,
        ),
      );
    },

    /**
     * Applies a changed interval to feeds the reader already follows, instead
     * of leaving them on the old cadence until their next fetch recomputes it.
     *
     * Feeds in a retry backoff are left alone: choosing "every 15 minutes" is
     * not a request to hit a failing server four times an hour, and the
     * failure path owns `retry_at`.
     */
    async rescheduleOwnerFeeds(
      input: { ownerId: string; now: Date },
      executor: Executor = database,
    ): Promise<void> {
      await executor.execute(sql`
        update ${feed} as f
        set next_fetch_at = case
              when d.demand is null then null
              else greatest(
                ${input.now}::timestamptz,
                coalesce(f.last_checked_at, ${input.now}::timestamptz)
                  + make_interval(secs => d.demand)
              )
            end,
            updated_at = ${input.now}::timestamptz
        from (
          select s.feed_id,
                 min(nullif(
                   coalesce(p.refresh_interval, ${DEFAULT_REFRESH_INTERVAL_SECONDS}),
                   0
                 )) as demand
          from ${subscription} s
          left join ${userPreference} p on p.owner_id = s.owner_id
          where s.feed_id in (
            select feed_id from ${subscription} where owner_id = ${input.ownerId}
          )
          group by s.feed_id
        ) as d
        where f.id = d.feed_id and f.retry_at is null
      `);
    },

    /**
     * The two answers the reading list needs about freshness, from one query:
     * when its feeds were last reached, and how much has arrived since the
     * list was loaded. `feedIds` is what a scoped refresh acts on, so the
     * control and the status can never describe different feeds.
     */
    async refreshStatus(input: {
      ownerId: string;
      scope?: RefreshScope;
      since?: Date | null;
    }): Promise<{
      feedIds: string[];
      lastUpdatedAt: Date | null;
      newItemCount: number;
      asOf: Date;
    }> {
      // The marker the caller echoes back next time. Arrivals are compared
      // against feed_item.received_at, a server clock, so the marker has to
      // come from the same clock — a browser running slow would otherwise
      // count the same articles forever.
      const asOf = new Date();
      // The same predicate the item list is built from, so the control and the
      // list it sits above can never disagree about which feeds are in scope.
      const scope = buildItemScopePredicate(input.ownerId, {
        feedId: input.scope?.feedId ?? undefined,
        categoryId: input.scope?.categoryId ?? undefined,
        uncategorized: input.scope?.uncategorized,
      });
      const rows = await database
        .select({
          feedId: subscription.feedId,
          lastSuccessfulFetchAt: feed.lastSuccessfulFetchAt,
        })
        .from(subscription)
        .innerJoin(feed, eq(feed.id, subscription.feedId))
        .where(scope);

      const lastUpdatedAt = rows.reduce<Date | null>((latest, row) => {
        if (!row.lastSuccessfulFetchAt) return latest;
        return latest && latest >= row.lastSuccessfulFetchAt
          ? latest
          : row.lastSuccessfulFetchAt;
      }, null);

      if (!input.since || rows.length === 0) {
        return {
          feedIds: rows.map((row) => row.feedId),
          lastUpdatedAt,
          newItemCount: 0,
          asOf,
        };
      }

      const [counted] = await database
        .select({ newItemCount: sql<number>`count(${feedItem.id})` })
        .from(subscription)
        .innerJoin(feedItem, eq(feedItem.feedId, subscription.feedId))
        .where(and(scope, gt(feedItem.receivedAt, input.since)));

      return {
        feedIds: rows.map((row) => row.feedId),
        lastUpdatedAt,
        newItemCount: Number(counted?.newItemCount ?? 0),
        asOf,
      };
    },

    async recordAttempt(input: typeof feedFetchAttempt.$inferInsert) {
      const [attempt] = await database
        .insert(feedFetchAttempt)
        .values(input)
        .returning({ id: feedFetchAttempt.id });
      return attempt?.id ?? null;
    },

    async complete(input: {
      feedId: string;
      leaseToken: string;
      now: Date;
      nextFetchAt: Date | null;
      retryAt?: Date | null;
      etag?: string | null;
      lastModified?: string | null;
      canonicalUrl?: string;
      health?: "active" | "stale" | "error";
      failureCount?: number;
      likelyPermanentFailureAt?: Date | null;
      lastSuccessfulFetchAt?: Date | null;
    }): Promise<boolean> {
      const [updated] = await database
        .update(feed)
        .set({
          nextFetchAt: input.nextFetchAt,
          retryAt: input.retryAt ?? null,
          ...(input.etag === undefined ? {} : { etag: input.etag }),
          ...(input.lastModified === undefined
            ? {}
            : { lastModified: input.lastModified }),
          ...(input.canonicalUrl === undefined
            ? {}
            : { canonicalUrl: input.canonicalUrl }),
          lastCheckedAt: input.now,
          ...(input.lastSuccessfulFetchAt === undefined
            ? {}
            : { lastSuccessfulFetchAt: input.lastSuccessfulFetchAt }),
          ...(input.health ? { health: input.health } : {}),
          ...(input.failureCount === undefined
            ? {}
            : { failureCount: input.failureCount }),
          ...(input.likelyPermanentFailureAt === undefined
            ? {}
            : { likelyPermanentFailureAt: input.likelyPermanentFailureAt }),
          leaseToken: null,
          leaseExpiresAt: null,
          updatedAt: input.now,
        })
        .where(
          and(eq(feed.id, input.feedId), eq(feed.leaseToken, input.leaseToken)),
        )
        .returning({ id: feed.id });
      return Boolean(updated);
    },

    async healthSummary(ownerId: string) {
      const rows = await database
        .select({
          health: feed.health,
          lastSuccessfulFetchAt: feed.lastSuccessfulFetchAt,
        })
        .from(feed)
        .innerJoin(subscription, eq(subscription.feedId, feed.id))
        .where(eq(subscription.ownerId, ownerId));
      const counts = new Map<string, number>();
      for (const row of rows) {
        const health = deriveFeedHealth({
          storedHealth: row.health,
          lastSuccessfulFetchAt: row.lastSuccessfulFetchAt,
        });
        counts.set(health, (counts.get(health) ?? 0) + 1);
      }
      const recentAttempts = await database
        .selectDistinctOn([feedFetchAttempt.feedId], {
          feedId: feedFetchAttempt.feedId,
          startedAt: feedFetchAttempt.startedAt,
          finishedAt: feedFetchAttempt.finishedAt,
          outcome: feedFetchAttempt.outcome,
          httpStatus: feedFetchAttempt.httpStatus,
          durationMs: feedFetchAttempt.durationMs,
          parsedCount: feedFetchAttempt.parsedCount,
          insertedCount: feedFetchAttempt.insertedCount,
          updatedCount: feedFetchAttempt.updatedCount,
          retryAt: feedFetchAttempt.retryAt,
          nextFetchAt: feedFetchAttempt.nextFetchAt,
          errorCategory: feedFetchAttempt.errorCategory,
        })
        .from(feedFetchAttempt)
        .innerJoin(
          subscription,
          eq(subscription.feedId, feedFetchAttempt.feedId),
        )
        .where(
          and(
            eq(subscription.ownerId, ownerId),
            sql`${feedFetchAttempt.outcome} not in ('success', 'not_modified')`,
          ),
        )
        .orderBy(asc(feedFetchAttempt.feedId), desc(feedFetchAttempt.startedAt))
        .limit(100);
      return {
        counts: [...counts].map(([health, count]) => ({ health, count })),
        recentAttempts,
        slowAttempts: recentAttempts.filter(
          (attempt) => (attempt.durationMs ?? 0) >= 5_000,
        ),
        rateLimitedAttempts: recentAttempts.filter(
          (attempt) => attempt.errorCategory === "rate_limited",
        ),
        failedAttempts: recentAttempts.filter(
          (attempt) =>
            attempt.outcome !== "success" && attempt.outcome !== "not_modified",
        ),
      };
    },
  };
}
