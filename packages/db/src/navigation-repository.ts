import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type * as schema from "./schema";
import {
  bookmark,
  category,
  feed,
  feedItem,
  itemReadState,
  subscription,
} from "./schema";

type Database = NodePgDatabase<typeof schema>;
type Transaction = Parameters<Database["transaction"]>[0] extends (
  tx: infer InnerTransaction,
) => unknown
  ? InnerTransaction
  : never;

export type NavigationFeed = {
  subscriptionId: string;
  feedId: string;
  title: string;
  customTitle: string | null;
  iconUrl: string | null;
  categoryId: string | null;
  itemCount: number;
  unreadCount: number;
};

export type NavigationCategory = {
  id: string;
  name: string;
  position: number;
};

export type NavigationSnapshot = {
  categories: Array<
    NavigationCategory & {
      itemCount: number;
      unreadCount: number;
      feeds: NavigationFeed[];
    }
  >;
  uncategorized: {
    itemCount: number;
    unreadCount: number;
    feeds: NavigationFeed[];
  };
  total: { itemCount: number; unreadCount: number };
  saved: { count: number };
};

export class NavigationResourceNotFoundError extends Error {
  constructor(message = "Navigation resource was not found") {
    super(message);
    this.name = "NavigationResourceNotFoundError";
  }
}

export function formatCount(count: number) {
  return {
    label: count > 99 ? "99+" : String(count),
    accessible: String(count),
  };
}

export function buildNavigationSnapshot(
  categories: NavigationCategory[],
  feeds: NavigationFeed[],
  savedCount: number,
): NavigationSnapshot {
  const byCategory = new Map<string, NavigationFeed[]>();
  const uncategorized: NavigationFeed[] = [];
  const categoryIds = new Set(categories.map((current) => current.id));
  for (const currentFeed of feeds) {
    if (
      currentFeed.categoryId === null ||
      !categoryIds.has(currentFeed.categoryId)
    ) {
      uncategorized.push(currentFeed);
      continue;
    }
    const categoryFeeds = byCategory.get(currentFeed.categoryId) ?? [];
    categoryFeeds.push(currentFeed);
    byCategory.set(currentFeed.categoryId, categoryFeeds);
  }

  const summarize = (currentFeeds: NavigationFeed[]) => ({
    itemCount: currentFeeds.reduce(
      (total, current) => total + current.itemCount,
      0,
    ),
    unreadCount: currentFeeds.reduce(
      (total, current) => total + current.unreadCount,
      0,
    ),
    feeds: currentFeeds,
  });

  return {
    categories: categories
      .toSorted((left, right) => left.position - right.position)
      .map((currentCategory) => ({
        ...currentCategory,
        ...summarize(byCategory.get(currentCategory.id) ?? []),
      })),
    uncategorized: summarize(uncategorized),
    total: {
      itemCount: feeds.reduce((total, current) => total + current.itemCount, 0),
      unreadCount: feeds.reduce(
        (total, current) => total + current.unreadCount,
        0,
      ),
    },
    saved: { count: savedCount },
  };
}

export function createNavigationRepository(database: Database) {
  return {
    async getSnapshot(ownerId: string) {
      return readSnapshot(database, ownerId);
    },

    async assignSubscriptionCategory(
      ownerId: string,
      subscriptionId: string,
      categoryId: string | null,
    ) {
      return database.transaction(async (tx) => {
        if (categoryId !== null) {
          const [ownedCategory] = await tx
            .select({ id: category.id })
            .from(category)
            .where(
              and(
                eq(category.ownerId, ownerId),
                eq(category.id, categoryId),
                isNull(category.pendingDeleteAt),
              ),
            )
            .limit(1);
          if (!ownedCategory) {
            throw new NavigationResourceNotFoundError("Category was not found");
          }
        }

        const [updated] = await tx
          .update(subscription)
          .set({ categoryId, updatedAt: new Date() })
          .where(
            and(
              eq(subscription.ownerId, ownerId),
              eq(subscription.id, subscriptionId),
            ),
          )
          .returning({ id: subscription.id });
        if (!updated) {
          throw new NavigationResourceNotFoundError(
            "Subscription was not found",
          );
        }
        return readSnapshot(tx, ownerId);
      });
    },
  };
}

async function readSnapshot(database: Database | Transaction, ownerId: string) {
  const [categoryRows, feedRows, savedRows] = await Promise.all([
    database
      .select({
        id: category.id,
        name: category.name,
        position: category.position,
      })
      .from(category)
      .where(
        and(eq(category.ownerId, ownerId), isNull(category.pendingDeleteAt)),
      )
      .orderBy(asc(category.position), asc(category.id)),
    database
      .select({
        subscriptionId: subscription.id,
        feedId: feed.id,
        title: feed.title,
        customTitle: subscription.customTitle,
        iconUrl: feed.iconUrl,
        categoryId: subscription.categoryId,
        itemCount: sql<number>`count(${feedItem.id})`,
        unreadCount: sql<number>`count(${feedItem.id}) filter (where ${itemReadState.itemId} is null or ${itemReadState.isRead} = false)`,
      })
      .from(subscription)
      .innerJoin(feed, eq(subscription.feedId, feed.id))
      .leftJoin(feedItem, eq(feedItem.feedId, feed.id))
      .leftJoin(
        itemReadState,
        and(
          eq(itemReadState.itemId, feedItem.id),
          eq(itemReadState.ownerId, ownerId),
        ),
      )
      .where(eq(subscription.ownerId, ownerId))
      .groupBy(
        subscription.id,
        feed.id,
        feed.title,
        subscription.customTitle,
        feed.iconUrl,
        subscription.categoryId,
      )
      .orderBy(asc(subscription.createdAt), asc(subscription.id)),
    database
      .select({ total: sql<number>`count(*)` })
      .from(bookmark)
      .where(eq(bookmark.ownerId, ownerId)),
  ]);

  return buildNavigationSnapshot(
    categoryRows,
    feedRows.map((row) => ({
      ...row,
      itemCount: Number(row.itemCount),
      unreadCount: Number(row.unreadCount),
    })),
    Number(savedRows[0]?.total ?? 0),
  );
}
