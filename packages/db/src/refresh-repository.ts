import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { deriveFeedHealth } from "./feed-health";
import type * as schema from "./schema";
import { feed, feedFetchAttempt, subscription } from "./schema";

type Database = NodePgDatabase<typeof schema>;

export type ClaimedFeed = typeof feed.$inferSelect & { leaseToken: string };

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

    async markDue(feedId: string, now: Date): Promise<void> {
      await database
        .update(feed)
        .set({ nextFetchAt: now, retryAt: null, updatedAt: now })
        .where(eq(feed.id, feedId));
    },

    async retryFeed(input: {
      ownerId: string;
      subscriptionId: string;
      now: Date;
    }): Promise<false | "queued" | "in_progress"> {
      const [ownedFeed] = await database
        .select({
          feedId: subscription.feedId,
          leaseExpiresAt: feed.leaseExpiresAt,
        })
        .from(subscription)
        .innerJoin(feed, eq(subscription.feedId, feed.id))
        .where(
          and(
            eq(subscription.id, input.subscriptionId),
            eq(subscription.ownerId, input.ownerId),
          ),
        )
        .limit(1);
      if (!ownedFeed) return false;
      const [updated] = await database
        .update(feed)
        .set({ nextFetchAt: input.now, retryAt: null, updatedAt: input.now })
        .where(
          and(
            eq(feed.id, ownedFeed.feedId),
            or(
              isNull(feed.leaseExpiresAt),
              lte(feed.leaseExpiresAt, input.now),
            ),
          ),
        )
        .returning({ id: feed.id });
      // A currently leased refresh already represents the requested retry.
      if (updated) return "queued";
      const [current] = await database
        .select({ leaseExpiresAt: feed.leaseExpiresAt })
        .from(feed)
        .where(eq(feed.id, ownedFeed.feedId))
        .limit(1);
      return current?.leaseExpiresAt && current.leaseExpiresAt > input.now
        ? "in_progress"
        : false;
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

    async getRefreshDemand(feedId: string): Promise<number | null> {
      const rows = await database
        .select({ refreshInterval: subscription.refreshInterval })
        .from(subscription)
        .where(eq(subscription.feedId, feedId));
      const automatic = rows
        .map((row) => row.refreshInterval)
        .filter((interval) => interval > 0);
      return automatic.length === 0 ? null : Math.min(...automatic);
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
