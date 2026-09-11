import { randomUUID } from "node:crypto";
import type { ParsedFeed } from "@feedline-monorepo/feed-ingestion";
import {
  createItemFingerprint,
  createLegacyItemFingerprint,
  normalizeCanonicalUrl,
  normalizeHtmlContent,
} from "@feedline-monorepo/feed-ingestion";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { deriveFeedHealth } from "./feed-health";
import {
  decodeItemCursor,
  encodeItemCursor,
  type ItemDestination,
  type ItemNavigationInput,
  type ItemPageCursor,
  itemPageInputSchema,
} from "./item-pagination";
import { buildItemScopePredicate } from "./item-scope";
import {
  buildSearchTerms,
  decodeSearchCursor,
  encodeSearchCursor,
  fingerprintSearchScope,
  resolveSearchRange,
  SEARCH_RESULT_WINDOW,
  searchItemsInputSchema,
} from "./item-search";
import {
  buildExcerptHeadline,
  buildHighlightSource,
  buildSearchQuerySql,
  buildWholeHeadline,
} from "./item-search-sql";
import type * as schema from "./schema";
import {
  bookmark,
  category,
  feed,
  feedFetchAttempt,
  feedItem,
  itemReadState,
  subscription,
} from "./schema";

type ExistingItem = typeof feedItem.$inferSelect;

type Database = NodePgDatabase<typeof schema>;
type Transaction = Parameters<Database["transaction"]>[0] extends (
  tx: infer InnerTransaction,
) => unknown
  ? InnerTransaction
  : never;
const READ_STATE_CHUNK_SIZE = 500;
const READ_STATE_MAX_RETRIES = 3;

type MatchCandidate = {
  feedId: string;
  identityKind: ExistingItem["identityKind"];
  identityValue: string;
  itemUrl: string | null;
  fingerprint: string | null;
  legacyFingerprint: string | null;
};

type MatchReason =
  | "exact"
  | "url"
  | "current-fingerprint"
  | "legacy-fingerprint";

type MatchedItem = ExistingItem & { matchReason: MatchReason };

export type UpsertFeedInput = {
  ownerId: string;
  sourceUrl: string;
  parsedFeed: ParsedFeed;
  categoryId?: string | null;
  customTitle?: string | null;
  /**
   * When adding or importing fetched this feed. That fetch happened outside
   * the refresh job, so it is recorded here as a success and clears whatever
   * failure it disproves. The refresh job leaves it unset: its lease-guarded
   * completion owns what a refresh learned.
   */
  fetchedAt?: Date;
};

export type UpsertFeedResult = {
  feedId: string;
  subscriptionCreated: boolean;
  insertedCount: number;
  updatedCount: number;
};

export class SubscriptionNotFoundError extends Error {
  constructor(message = "Subscription was not found") {
    super(message);
    this.name = "SubscriptionNotFoundError";
  }
}

export function findMatchingItem(
  existing: ExistingItem[],
  candidate: MatchCandidate,
): MatchedItem | null {
  const sameFeed = existing.filter((item) => item.feedId === candidate.feedId);
  const exact = sameFeed.find(
    (item) =>
      item.identityKind === candidate.identityKind &&
      item.identityValue === candidate.identityValue,
  );
  if (exact) return { ...exact, matchReason: "exact" };

  const canonicalUrl = candidate.itemUrl
    ? normalizeCanonicalUrl(candidate.itemUrl)
    : null;
  const byUrl = canonicalUrl
    ? sameFeed.find(
        (item) => normalizeCanonicalUrl(item.itemUrl ?? "") === canonicalUrl,
      )
    : undefined;
  if (byUrl) return { ...byUrl, matchReason: "url" };

  for (const [fingerprint, matchReason] of [
    [candidate.fingerprint, "current-fingerprint"],
    [candidate.legacyFingerprint, "legacy-fingerprint"],
  ] as const) {
    if (!fingerprint) continue;
    const match = sameFeed.find(
      (item) =>
        item.identityKind === "fingerprint" &&
        item.identityValue === fingerprint,
    );
    if (match) return { ...match, matchReason };
  }
  return null;
}

export function compareItemOrder(
  left: Pick<ExistingItem, "publishedAt" | "receivedAt" | "id">,
  right: Pick<ExistingItem, "publishedAt" | "receivedAt" | "id">,
) {
  if (left.publishedAt !== null && right.publishedAt === null) return -1;
  if (left.publishedAt === null && right.publishedAt !== null) return 1;

  const publishedComparison = compareDatesDesc(
    left.publishedAt,
    right.publishedAt,
  );
  if (publishedComparison !== 0) return publishedComparison;

  const receivedComparison = compareDatesDesc(
    left.receivedAt,
    right.receivedAt,
  );
  if (receivedComparison !== 0) return receivedComparison;
  return right.id.localeCompare(left.id);
}

export function createFeedRepository(database: Database) {
  return {
    async seedGuestFeeds(input: {
      ownerId: string;
      categories: Array<{ name: string }>;
      feeds: Array<{
        title: string;
        feedUrl: string;
        siteUrl: string | null;
        description: string | null;
        categoryName: string;
      }>;
    }) {
      return database.transaction(async (tx) => {
        const now = new Date();
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${input.ownerId}))`,
        );
        const existingCategories = await tx
          .select({
            id: category.id,
            normalizedName: category.normalizedName,
            pendingDeleteAt: category.pendingDeleteAt,
          })
          .from(category)
          .where(eq(category.ownerId, input.ownerId));
        const categoryIds = new Map(
          existingCategories.map((current) => [
            current.normalizedName,
            current.id,
          ]),
        );
        const canonicalFeedUrls = input.feeds.map((current) =>
          normalizeCanonicalUrl(current.feedUrl),
        );
        if (canonicalFeedUrls.some((current) => !current)) {
          throw new Error("Guest feed seed contains an invalid URL");
        }
        const existingSubscriptions = await tx
          .select({
            canonicalUrl: feed.canonicalUrl,
            categoryId: subscription.categoryId,
          })
          .from(subscription)
          .innerJoin(feed, eq(subscription.feedId, feed.id))
          .where(
            and(
              eq(subscription.ownerId, input.ownerId),
              inArray(feed.canonicalUrl, canonicalFeedUrls as string[]),
            ),
          );
        const categoryByFeedUrl = new Map(
          existingSubscriptions
            .filter((current) => current.categoryId !== null)
            .map((current) => [
              current.canonicalUrl,
              current.categoryId as string,
            ]),
        );
        const activeCategoryIds = new Set(
          existingCategories
            .filter((current) => current.pendingDeleteAt === null)
            .map((current) => current.id),
        );

        for (const [position, current] of input.categories.entries()) {
          const normalizedName = current.name.toLowerCase();
          if (!categoryIds.has(normalizedName)) {
            const renamedCategoryId = input.feeds
              .filter((feedInput) => feedInput.categoryName === current.name)
              .map((feedInput) =>
                categoryByFeedUrl.get(
                  normalizeCanonicalUrl(feedInput.feedUrl) ?? "",
                ),
              )
              .find(
                (categoryId): categoryId is string =>
                  categoryId !== undefined && activeCategoryIds.has(categoryId),
              );
            if (renamedCategoryId)
              categoryIds.set(normalizedName, renamedCategoryId);
          }
          if (categoryIds.has(normalizedName)) continue;
          const [saved] = await tx
            .insert(category)
            .values({
              ownerId: input.ownerId,
              name: current.name,
              normalizedName,
              position,
            })
            .onConflictDoNothing({
              target: [category.ownerId, category.normalizedName],
            })
            .returning({ id: category.id });
          if (saved) categoryIds.set(normalizedName, saved.id);
        }

        const feedRows = input.feeds.map((current) => ({
          canonicalUrl: normalizeCanonicalUrl(current.feedUrl),
          title: current.title,
          description: current.description,
          siteUrl: current.siteUrl
            ? normalizeCanonicalUrl(current.siteUrl)
            : null,
          nextFetchAt: now,
        }));
        const validFeedRows = feedRows as Array<{
          canonicalUrl: string;
          title: string;
          description: string | null;
          siteUrl: string | null;
          nextFetchAt: Date;
        }>;
        await tx
          .insert(feed)
          .values(validFeedRows)
          .onConflictDoNothing({ target: feed.canonicalUrl });

        const savedFeeds = await tx
          .select({ id: feed.id, canonicalUrl: feed.canonicalUrl })
          .from(feed)
          .where(
            inArray(
              feed.canonicalUrl,
              validFeedRows.map((current) => current.canonicalUrl),
            ),
          );
        const feedIds = new Map(
          savedFeeds.map((current) => [current.canonicalUrl, current.id]),
        );
        await tx
          .update(feed)
          .set({ orphanedAt: null, updatedAt: now })
          .where(
            inArray(
              feed.id,
              savedFeeds.map((current) => current.id),
            ),
          );

        await tx
          .insert(subscription)
          .values(
            input.feeds.map((current) => ({
              ownerId: input.ownerId,
              feedId: feedIds.get(
                normalizeCanonicalUrl(current.feedUrl) ?? "",
              ) as string,
              categoryId:
                categoryIds.get(current.categoryName.toLowerCase()) ?? null,
            })),
          )
          .onConflictDoNothing({
            target: [subscription.ownerId, subscription.feedId],
          });

        return input.feeds.map(
          (current) =>
            feedIds.get(normalizeCanonicalUrl(current.feedUrl) ?? "") as string,
        );
      });
    },
    async listItems(ownerId: string, input: unknown = {}) {
      const page = itemPageInputSchema.parse(input);
      const cursor = page.cursor ? decodeItemCursor(page.cursor) : null;
      const destination: ItemDestination = {
        feedId: page.feedId,
        categoryId: page.categoryId,
        uncategorized: page.uncategorized,
      };
      if (cursor && !cursorMatchesDestination(cursor, destination)) {
        throw new Error("Invalid item cursor");
      }

      const scope = buildItemScopePredicate(ownerId, destination);
      const [rows, countRows] = await Promise.all([
        database
          .select({
            id: feedItem.id,
            feedId: feed.id,
            title: feedItem.title,
            summary: feedItem.summary,
            itemUrl: feedItem.itemUrl,
            publishedAt: feedItem.publishedAt,
            receivedAt: feedItem.receivedAt,
            sourceTitle: sql<string>`coalesce(${subscription.customTitle}, ${feed.title})`,
            iconUrl: feed.iconUrl,
            hasContent: sql<boolean>`${feedItem.contentHtml} is not null`,
            isRead: sql<boolean>`coalesce(${itemReadState.isRead}, false)`,
            isBookmarked: isBookmarkedColumn,
          })
          .from(subscription)
          .innerJoin(feed, eq(subscription.feedId, feed.id))
          .innerJoin(feedItem, eq(feedItem.feedId, feed.id))
          .leftJoin(
            itemReadState,
            and(
              eq(itemReadState.itemId, feedItem.id),
              eq(itemReadState.ownerId, ownerId),
            ),
          )
          .leftJoin(bookmark, buildOwnedBookmarkJoin(ownerId))
          .where(and(scope, buildItemCursorPredicate(cursor)))
          .orderBy(
            asc(
              sql`case when ${feedItem.publishedAt} is null then 1 else 0 end`,
            ),
            desc(normalizedTimestamp(feedItem.publishedAt)),
            desc(normalizedTimestamp(feedItem.receivedAt)),
            desc(feedItem.id),
          )
          .limit(page.limit + 1),
        database
          .select({
            itemCount: sql<number>`count(${feedItem.id})`,
            unreadCount: sql<number>`count(${feedItem.id}) filter (where ${itemReadState.itemId} is null or ${itemReadState.isRead} = false)`,
          })
          .from(subscription)
          .innerJoin(feedItem, eq(feedItem.feedId, subscription.feedId))
          .leftJoin(
            itemReadState,
            and(
              eq(itemReadState.itemId, feedItem.id),
              eq(itemReadState.ownerId, ownerId),
            ),
          )
          .where(scope),
      ]);

      const hasNextPage = rows.length > page.limit;
      const items = hasNextPage ? rows.slice(0, page.limit) : rows;
      const lastItem = items.at(-1);
      return {
        items,
        nextCursor:
          hasNextPage && lastItem
            ? encodeItemCursor({
                hasPublishedAt: lastItem.publishedAt !== null,
                publishedAt: lastItem.publishedAt?.toISOString() ?? null,
                receivedAt: lastItem.receivedAt.toISOString(),
                id: lastItem.id,
                feedId: destination.feedId ?? null,
                categoryId: destination.categoryId ?? null,
                uncategorized: destination.uncategorized ?? false,
              })
            : null,
        itemCount: Number(countRows[0]?.itemCount ?? 0),
        unreadCount: Number(countRows[0]?.unreadCount ?? 0),
      };
    },
    async searchItems(ownerId: string, input: unknown = {}) {
      const page = searchItemsInputSchema.parse(input);
      const fingerprint = fingerprintSearchScope(page);
      const cursor = page.cursor
        ? decodeSearchCursor(page.cursor, fingerprint)
        : null;
      const offset = cursor?.offset ?? 0;

      const searchQuery = buildSearchQuerySql(buildSearchTerms(page.query));
      // Inferred rather than declared, so it cannot drift from the row the query
      // below actually selects.
      const emptyPage = {
        items: [],
        nextCursor: null,
        totalCount: 0,
        truncated: false,
      };
      if (!searchQuery) return emptyPage;

      const scope = and(
        buildItemScopePredicate(ownerId, {
          feedId: page.feedId,
          categoryId: page.categoryId,
          uncategorized: page.uncategorized,
        }),
        sql`${feedItem.searchVector} @@ ${searchQuery}`,
        buildSearchRangePredicate(resolveSearchRange(page)),
      );

      // A page never reaches past the window, so an offset near the end returns a
      // short page rather than spilling over it.
      const limit = Math.max(
        0,
        Math.min(page.limit + 1, SEARCH_RESULT_WINDOW - offset),
      );
      if (limit === 0) return emptyPage;

      const rank = sql`ts_rank_cd(${feedItem.searchVector}, ${searchQuery}, 32)`;
      const [rows, countRows] = await Promise.all([
        database
          .select({
            id: feedItem.id,
            feedId: feed.id,
            title: feedItem.title,
            titleHighlight: buildWholeHeadline(
              buildHighlightSource(feedItem.title),
              searchQuery,
            ),
            summaryHighlight: buildExcerptHeadline(
              feedItem.summary,
              searchQuery,
            ),
            itemUrl: feedItem.itemUrl,
            publishedAt: feedItem.publishedAt,
            receivedAt: feedItem.receivedAt,
            sourceTitle: sql<string>`coalesce(${subscription.customTitle}, ${feed.title})`,
            iconUrl: feed.iconUrl,
            hasContent: sql<boolean>`${feedItem.contentHtml} is not null`,
            isRead: sql<boolean>`coalesce(${itemReadState.isRead}, false)`,
            isBookmarked: isBookmarkedColumn,
          })
          .from(subscription)
          .innerJoin(feed, eq(subscription.feedId, feed.id))
          .innerJoin(feedItem, eq(feedItem.feedId, feed.id))
          .leftJoin(
            itemReadState,
            and(
              eq(itemReadState.itemId, feedItem.id),
              eq(itemReadState.ownerId, ownerId),
            ),
          )
          .leftJoin(bookmark, buildOwnedBookmarkJoin(ownerId))
          .where(scope)
          .orderBy(
            ...(page.sort === "relevance" ? [desc(rank)] : []),
            desc(itemInstant),
            desc(feedItem.id),
          )
          .limit(limit)
          .offset(offset),
        // Counting is bounded by the window, so a common word cannot make the count
        // more expensive than the page it accompanies.
        database.select({ total: sql<number>`count(*)` }).from(
          database
            .select({ id: feedItem.id })
            .from(subscription)
            .innerJoin(feedItem, eq(feedItem.feedId, subscription.feedId))
            .where(scope)
            .limit(SEARCH_RESULT_WINDOW + 1)
            .as("bounded_matches"),
        ),
      ]);

      const matchCount = Number(countRows[0]?.total ?? 0);
      const hasNextPage = rows.length > page.limit;
      const items = hasNextPage ? rows.slice(0, page.limit) : rows;
      return {
        items,
        nextCursor: hasNextPage
          ? encodeSearchCursor({ offset: offset + items.length, fingerprint })
          : null,
        totalCount: Math.min(matchCount, SEARCH_RESULT_WINDOW),
        truncated: matchCount > SEARCH_RESULT_WINDOW,
      };
    },
    async getItem(ownerId: string, itemId: string) {
      // A saved article stays readable after its feed is unsubscribed — the removal
      // dialog promises exactly that — so a bookmark row grants access on its own.
      const [item] = await database
        .select({
          id: feedItem.id,
          title: feedItem.title,
          contentHtml: feedItem.contentHtml,
          author: feedItem.author,
          itemUrl: feedItem.itemUrl,
          publishedAt: feedItem.publishedAt,
          receivedAt: feedItem.receivedAt,
          sourceTitle: sql<string>`coalesce(${subscription.customTitle}, ${feed.title})`,
          sourceUrl: feed.canonicalUrl,
          iconUrl: feed.iconUrl,
          isBookmarked: isBookmarkedColumn,
        })
        .from(feedItem)
        .innerJoin(feed, eq(feedItem.feedId, feed.id))
        .leftJoin(
          subscription,
          and(
            eq(subscription.feedId, feed.id),
            eq(subscription.ownerId, ownerId),
          ),
        )
        .leftJoin(bookmark, buildOwnedBookmarkJoin(ownerId))
        .where(
          and(
            eq(feedItem.id, itemId),
            or(isNotNull(subscription.id), isNotNull(bookmark.itemId)),
          ),
        )
        .limit(1);
      if (!item) return null;
      return {
        ...item,
        contentHtml: normalizeHtmlContent(item.contentHtml, {
          baseUrl: item.itemUrl ?? item.sourceUrl,
        }),
      };
    },
    async getItemNavigation(ownerId: string, input: ItemNavigationInput) {
      const destination: ItemDestination = {
        feedId: input.feedId,
        categoryId: input.categoryId,
        uncategorized: input.uncategorized,
      };
      const scope = buildItemScopePredicate(ownerId, destination);
      const [current] = await database
        .select({
          id: feedItem.id,
          publishedAt: feedItem.publishedAt,
          receivedAt: feedItem.receivedAt,
        })
        .from(subscription)
        .innerJoin(feedItem, eq(feedItem.feedId, subscription.feedId))
        .where(and(scope, eq(feedItem.id, input.itemId)))
        .limit(1);

      if (!current) return null;

      const [previous, next] = await Promise.all([
        database
          .select({ id: feedItem.id })
          .from(subscription)
          .innerJoin(feedItem, eq(feedItem.feedId, subscription.feedId))
          .where(and(scope, buildAdjacentItemPredicate(current, "previous")))
          .orderBy(
            desc(
              sql`case when ${feedItem.publishedAt} is null then 1 else 0 end`,
            ),
            asc(normalizedTimestamp(feedItem.publishedAt)),
            asc(normalizedTimestamp(feedItem.receivedAt)),
            asc(feedItem.id),
          )
          .limit(1),
        database
          .select({ id: feedItem.id })
          .from(subscription)
          .innerJoin(feedItem, eq(feedItem.feedId, subscription.feedId))
          .where(and(scope, buildAdjacentItemPredicate(current, "next")))
          .orderBy(
            asc(
              sql`case when ${feedItem.publishedAt} is null then 1 else 0 end`,
            ),
            desc(normalizedTimestamp(feedItem.publishedAt)),
            desc(normalizedTimestamp(feedItem.receivedAt)),
            desc(feedItem.id),
          )
          .limit(1),
      ]);

      return {
        previous: previous[0] ?? null,
        next: next[0] ?? null,
      };
    },
    async setItemReadState(input: {
      ownerId: string;
      itemId: string;
      isRead: boolean;
    }) {
      return database.transaction(async (tx) => {
        await lockReadStateMutations(tx, input.ownerId);

        const [ownedItem] = await tx
          .select({ id: feedItem.id })
          .from(subscription)
          .innerJoin(feedItem, eq(feedItem.feedId, subscription.feedId))
          .where(
            and(
              eq(subscription.ownerId, input.ownerId),
              eq(feedItem.id, input.itemId),
            ),
          )
          .limit(1);
        if (!ownedItem) throw new Error("Feed item was not found");

        const now = new Date();
        const [state] = await tx
          .insert(itemReadState)
          .values({
            ownerId: input.ownerId,
            itemId: input.itemId,
            isRead: input.isRead,
            operationId: null,
            readAt: input.isRead ? now : null,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [itemReadState.ownerId, itemReadState.itemId],
            set: {
              isRead: input.isRead,
              readAt: input.isRead ? now : null,
              operationId: null,
              updatedAt: now,
            },
          })
          .returning({
            itemId: itemReadState.itemId,
            isRead: itemReadState.isRead,
          });
        if (!state) throw new Error("Feed item read state was not saved");
        return state;
      });
    },
    async markAllAsRead(input: {
      ownerId: string;
      feedId?: string;
      categoryId?: string;
      uncategorized?: true;
    }) {
      const destination: ItemDestination = {
        feedId: input.feedId,
        categoryId: input.categoryId,
        uncategorized: input.uncategorized,
      };
      const runTransaction = () =>
        database.transaction(
          async (tx) => {
            await lockReadStateMutations(tx, input.ownerId);

            const operationId = randomUUID();
            const now = new Date();
            let changedCount = 0;
            let lastItemId: string | null = null;

            while (true) {
              const unreadItems = await tx
                .select({ id: feedItem.id })
                .from(subscription)
                .innerJoin(feedItem, eq(feedItem.feedId, subscription.feedId))
                .leftJoin(
                  itemReadState,
                  and(
                    eq(itemReadState.itemId, feedItem.id),
                    eq(itemReadState.ownerId, input.ownerId),
                  ),
                )
                .where(
                  and(
                    buildItemScopePredicate(input.ownerId, destination),
                    or(
                      isNull(itemReadState.itemId),
                      eq(itemReadState.isRead, false),
                    ),
                    lastItemId ? gt(feedItem.id, lastItemId) : undefined,
                  ),
                )
                .orderBy(asc(feedItem.id))
                .limit(READ_STATE_CHUNK_SIZE);
              if (unreadItems.length === 0) break;

              await tx
                .insert(itemReadState)
                .values(
                  unreadItems.map(({ id }) => ({
                    ownerId: input.ownerId,
                    itemId: id,
                    isRead: true,
                    readAt: now,
                    operationId,
                    updatedAt: now,
                  })),
                )
                .onConflictDoUpdate({
                  target: [itemReadState.ownerId, itemReadState.itemId],
                  set: {
                    isRead: true,
                    readAt: now,
                    operationId,
                    updatedAt: now,
                  },
                });
              changedCount += unreadItems.length;
              lastItemId = unreadItems.at(-1)?.id ?? lastItemId;
            }

            return {
              changedCount,
              operationId: changedCount > 0 ? operationId : null,
            };
          },
          { isolationLevel: "read committed" },
        );
      for (let attempt = 0; attempt < READ_STATE_MAX_RETRIES; attempt += 1) {
        try {
          return await runTransaction();
        } catch (error) {
          if (
            !isSerializationFailure(error) ||
            attempt === READ_STATE_MAX_RETRIES - 1
          ) {
            throw error;
          }
        }
      }
      throw new Error("Bulk read-state update failed");
    },
    async undoReadState(input: { ownerId: string; operationId: string }) {
      const restored = await database
        .update(itemReadState)
        .set({ isRead: false, readAt: null, updatedAt: new Date() })
        .where(
          and(
            eq(itemReadState.ownerId, input.ownerId),
            eq(itemReadState.isRead, true),
            eq(itemReadState.operationId, input.operationId),
          ),
        );
      return { restoredCount: restored.rowCount };
    },
    async listSubscriptions(ownerId: string) {
      const rows = await database
        .select({
          id: subscription.id,
          feedId: feed.id,
          title: feed.title,
          description: feed.description,
          canonicalUrl: feed.canonicalUrl,
          siteUrl: feed.siteUrl,
          iconUrl: feed.iconUrl,
          categoryId: subscription.categoryId,
          customTitle: subscription.customTitle,
          health: feed.health,
          lastCheckedAt: feed.lastCheckedAt,
          lastSuccessfulFetchAt: feed.lastSuccessfulFetchAt,
          likelyPermanentFailureAt: feed.likelyPermanentFailureAt,
          failureCount: feed.failureCount,
          nextRetryAt: feed.retryAt,
        })
        .from(subscription)
        .innerJoin(feed, eq(subscription.feedId, feed.id))
        .where(eq(subscription.ownerId, ownerId))
        .orderBy(asc(subscription.createdAt), asc(subscription.id));
      const feedIds = rows.map((row) => row.feedId);
      if (feedIds.length === 0) return [];
      const failures = await database
        .selectDistinctOn([feedFetchAttempt.feedId], {
          feedId: feedFetchAttempt.feedId,
          errorCategory: feedFetchAttempt.errorCategory,
          httpStatus: feedFetchAttempt.httpStatus,
        })
        .from(feedFetchAttempt)
        .where(
          and(
            inArray(feedFetchAttempt.feedId, feedIds),
            sql`${feedFetchAttempt.outcome} not in ('success', 'not_modified')`,
            // Our own gateway turning a fetch away leaves `health` alone, so
            // it can never be the reason a feed is in error.
            sql`${feedFetchAttempt.errorCategory} is distinct from 'rate_limited'`,
          ),
        )
        .orderBy(
          asc(feedFetchAttempt.feedId),
          desc(feedFetchAttempt.startedAt),
        );
      const latestFailure = new Map<string, (typeof failures)[number]>();
      for (const failure of failures) {
        latestFailure.set(failure.feedId, failure);
      }
      return rows.map(({ health, ...row }) => ({
        ...row,
        health: deriveFeedHealth({
          storedHealth: health,
          lastSuccessfulFetchAt: row.lastSuccessfulFetchAt,
        }),
        errorCategory: latestFailure.get(row.feedId)?.errorCategory ?? null,
        httpStatus: latestFailure.get(row.feedId)?.httpStatus ?? null,
      }));
    },
    /**
     * The subscription list an OPML export is allowed to see.
     *
     * Deliberately narrower than `listSubscriptions`: it selects only what
     * belongs in a subscription list a reader hands to another product, so
     * health, failure counts, read state and bookmarks cannot reach the file
     * by accident. Adding a column here is a decision to publish it.
     *
     * A category awaiting deletion reads as no category, matching what the
     * sidebar already shows the owner.
     */
    async listSubscriptionsForExport(ownerId: string) {
      const categoryName = sql<
        string | null
      >`case when ${category.pendingDeleteAt} is null then ${category.name} end`;
      const categoryPosition = sql<
        number | null
      >`case when ${category.pendingDeleteAt} is null then ${category.position} end`;
      return (
        database
          .select({
            title: feed.title,
            customTitle: subscription.customTitle,
            canonicalUrl: feed.canonicalUrl,
            siteUrl: feed.siteUrl,
            description: feed.description,
            categoryName,
            categoryPosition,
          })
          .from(subscription)
          .innerJoin(feed, eq(subscription.feedId, feed.id))
          .leftJoin(
            category,
            and(
              eq(subscription.categoryId, category.id),
              eq(category.ownerId, ownerId),
            ),
          )
          .where(eq(subscription.ownerId, ownerId))
          // Postgres sorts nulls last under ASC, so uncategorized feeds land
          // after every named category without a second clause.
          .orderBy(
            asc(categoryPosition),
            asc(subscription.createdAt),
            asc(subscription.id),
          )
      );
    },
    /**
     * Of the given canonical URLs, the ones this owner already subscribes to.
     * OPML preview uses it to flag entries before any network work happens.
     */
    async findSubscribedCanonicalUrls(input: {
      ownerId: string;
      canonicalUrls: string[];
    }): Promise<string[]> {
      if (input.canonicalUrls.length === 0) return [];
      const rows = await database
        .select({ canonicalUrl: feed.canonicalUrl })
        .from(subscription)
        .innerJoin(feed, eq(subscription.feedId, feed.id))
        .where(
          and(
            eq(subscription.ownerId, input.ownerId),
            inArray(feed.canonicalUrl, input.canonicalUrls),
          ),
        );
      return rows.map((row) => row.canonicalUrl);
    },
    async upsertFeed(input: UpsertFeedInput): Promise<UpsertFeedResult> {
      const canonicalUrl = normalizeCanonicalUrl(input.sourceUrl);
      if (!canonicalUrl) {
        throw new Error("Feed source URL must be an absolute HTTP(S) URL");
      }

      // Recording the fetch is what lets a feed that fails on its very next
      // check still say when its articles last arrived.
      const fetched = input.fetchedAt
        ? {
            lastSuccessfulFetchAt: input.fetchedAt,
            health: "active" as const,
            failureCount: 0,
            likelyPermanentFailureAt: null,
            retryAt: null,
          }
        : {};
      return database.transaction(async (tx) => {
        const [savedFeed] = await tx
          .insert(feed)
          .values({
            canonicalUrl,
            title: input.parsedFeed.title,
            description: input.parsedFeed.description,
            siteUrl: canonicalizeOptional(
              input.parsedFeed.siteUrl,
              canonicalUrl,
            ),
            iconUrl: canonicalizeOptional(
              input.parsedFeed.iconUrl,
              canonicalUrl,
            ),
            ...fetched,
            nextFetchAt: new Date(),
          })
          .onConflictDoUpdate({
            target: feed.canonicalUrl,
            set: {
              title: input.parsedFeed.title,
              description: input.parsedFeed.description,
              siteUrl: canonicalizeOptional(
                input.parsedFeed.siteUrl,
                canonicalUrl,
              ),
              iconUrl: canonicalizeOptional(
                input.parsedFeed.iconUrl,
                canonicalUrl,
              ),
              updatedAt: new Date(),
              ...fetched,
              nextFetchAt: new Date(),
            },
          })
          .returning({ id: feed.id });

        if (!savedFeed) throw new Error("Feed upsert returned no feed");

        const [savedSubscription] = await tx
          .insert(subscription)
          .values({
            ownerId: input.ownerId,
            feedId: savedFeed.id,
            categoryId: input.categoryId ?? null,
            customTitle: input.customTitle ?? null,
          })
          .onConflictDoNothing({
            target: [subscription.ownerId, subscription.feedId],
          })
          .returning({ id: subscription.id });

        await tx
          .update(feed)
          .set({ orphanedAt: null, updatedAt: new Date() })
          .where(eq(feed.id, savedFeed.id));

        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${savedFeed.id}))`,
        );

        let insertedCount = 0;
        let updatedCount = 0;
        for (const entry of input.parsedFeed.entries) {
          const itemUrl = canonicalizeOptional(entry.url, canonicalUrl);
          const mutableFields = {
            title: entry.title,
            summary: entry.summary,
            contentHtml: entry.contentHtml,
            author: entry.author,
            itemUrl,
            publishedAt: entry.publishedAt,
          };
          const [savedItem] = await tx
            .insert(feedItem)
            .values({
              feedId: savedFeed.id,
              identityKind: entry.identityKind,
              identityValue:
                entry.identityKind === "url"
                  ? (itemUrl ?? entry.identity)
                  : entry.identity,
              ...mutableFields,
            })
            .onConflictDoUpdate({
              target: [
                feedItem.feedId,
                feedItem.identityKind,
                feedItem.identityValue,
              ],
              set: mutableFields,
            })
            .returning({
              id: feedItem.id,
              inserted: sql<boolean>`xmax = 0`,
            });

          if (!savedItem) throw new Error("Feed item upsert returned no item");
          if (!savedItem.inserted) {
            updatedCount += 1;
            continue;
          }

          const alias = await findAlias(
            tx,
            savedFeed.id,
            savedItem.id,
            itemUrl,
            createItemFingerprint(
              entry.title,
              entry.summary,
              entry.publishedAt,
            ),
            entry.legacyFingerprint ??
              createLegacyItemFingerprint(
                entry.title,
                entry.summary,
                entry.contentHtml,
              ),
          );
          if (!alias) {
            insertedCount += 1;
            continue;
          }

          await tx.delete(feedItem).where(eq(feedItem.id, savedItem.id));
          await tx
            .update(feedItem)
            .set({
              ...(alias.reason === "legacy-fingerprint"
                ? {
                    identityKind: entry.identityKind,
                    identityValue:
                      entry.identityKind === "url"
                        ? (itemUrl ?? entry.identity)
                        : entry.identity,
                  }
                : {}),
              ...mutableFields,
            })
            .where(eq(feedItem.id, alias.id));
          updatedCount += 1;
        }

        return {
          feedId: savedFeed.id,
          subscriptionCreated: Boolean(savedSubscription),
          insertedCount,
          updatedCount,
        };
      });
    },

    async updateSubscription(input: {
      ownerId: string;
      subscriptionId: string;
      customTitle: string | null;
      categoryId?: string | null;
    }) {
      return database.transaction(async (tx) => {
        if (input.categoryId !== undefined && input.categoryId !== null) {
          const [ownedCategory] = await tx
            .select({ id: category.id })
            .from(category)
            .where(
              and(
                eq(category.ownerId, input.ownerId),
                eq(category.id, input.categoryId),
                sql`${category.pendingDeleteAt} is null`,
              ),
            )
            .limit(1);
          if (!ownedCategory)
            throw new SubscriptionNotFoundError("Category was not found");
        }

        const [updated] = await tx
          .update(subscription)
          .set({
            customTitle: input.customTitle,
            ...(input.categoryId === undefined
              ? {}
              : { categoryId: input.categoryId }),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(subscription.ownerId, input.ownerId),
              eq(subscription.id, input.subscriptionId),
            ),
          )
          .returning();
        if (!updated) throw new SubscriptionNotFoundError();
        return updated;
      });
    },

    async removeSubscription(ownerId: string, subscriptionId: string) {
      return database.transaction(async (tx) => {
        const [removed] = await tx
          .delete(subscription)
          .where(
            and(
              eq(subscription.ownerId, ownerId),
              eq(subscription.id, subscriptionId),
            ),
          )
          .returning({ feedId: subscription.feedId });
        if (!removed) throw new SubscriptionNotFoundError();

        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${removed.feedId}))`,
        );

        const remaining = await tx
          .select({ id: subscription.id })
          .from(subscription)
          .where(eq(subscription.feedId, removed.feedId))
          .limit(1);
        const orphaned = remaining.length === 0;
        await tx
          .update(feed)
          .set({
            orphanedAt: orphaned ? new Date() : null,
            updatedAt: new Date(),
          })
          .where(eq(feed.id, removed.feedId));
        return { feedId: removed.feedId, orphaned };
      });
    },
  };
}

function isSerializationFailure(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "40001"
  );
}

async function lockReadStateMutations(tx: Transaction, ownerId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`);
}

function buildItemCursorPredicate(cursor: ItemPageCursor | null) {
  if (!cursor) return undefined;
  const publishedAt = cursor.publishedAt ? new Date(cursor.publishedAt) : null;
  const receivedAt = new Date(cursor.receivedAt);

  if (cursor.hasPublishedAt && publishedAt) {
    return or(
      isNull(feedItem.publishedAt),
      lt(normalizedTimestamp(feedItem.publishedAt), publishedAt),
      and(
        eq(normalizedTimestamp(feedItem.publishedAt), publishedAt),
        lt(normalizedTimestamp(feedItem.receivedAt), receivedAt),
      ),
      and(
        eq(normalizedTimestamp(feedItem.publishedAt), publishedAt),
        eq(normalizedTimestamp(feedItem.receivedAt), receivedAt),
        lt(feedItem.id, cursor.id),
      ),
    );
  }

  return and(
    isNull(feedItem.publishedAt),
    or(
      lt(normalizedTimestamp(feedItem.receivedAt), receivedAt),
      and(
        eq(normalizedTimestamp(feedItem.receivedAt), receivedAt),
        lt(feedItem.id, cursor.id),
      ),
    ),
  );
}

function buildAdjacentItemPredicate(
  current: Pick<ExistingItem, "publishedAt" | "receivedAt" | "id">,
  direction: "previous" | "next",
) {
  const publishedAt = current.publishedAt
    ? new Date(current.publishedAt)
    : null;
  const receivedAt = new Date(current.receivedAt);

  if (direction === "previous") {
    if (publishedAt) {
      return and(
        isNotNull(feedItem.publishedAt),
        or(
          gt(normalizedTimestamp(feedItem.publishedAt), publishedAt),
          and(
            eq(normalizedTimestamp(feedItem.publishedAt), publishedAt),
            gt(normalizedTimestamp(feedItem.receivedAt), receivedAt),
          ),
          and(
            eq(normalizedTimestamp(feedItem.publishedAt), publishedAt),
            eq(normalizedTimestamp(feedItem.receivedAt), receivedAt),
            gt(feedItem.id, current.id),
          ),
        ),
      );
    }

    return or(
      isNotNull(feedItem.publishedAt),
      and(
        isNull(feedItem.publishedAt),
        or(
          gt(normalizedTimestamp(feedItem.receivedAt), receivedAt),
          and(
            eq(normalizedTimestamp(feedItem.receivedAt), receivedAt),
            gt(feedItem.id, current.id),
          ),
        ),
      ),
    );
  }

  if (publishedAt) {
    return or(
      isNull(feedItem.publishedAt),
      lt(normalizedTimestamp(feedItem.publishedAt), publishedAt),
      and(
        eq(normalizedTimestamp(feedItem.publishedAt), publishedAt),
        lt(normalizedTimestamp(feedItem.receivedAt), receivedAt),
      ),
      and(
        eq(normalizedTimestamp(feedItem.publishedAt), publishedAt),
        eq(normalizedTimestamp(feedItem.receivedAt), receivedAt),
        lt(feedItem.id, current.id),
      ),
    );
  }

  return and(
    isNull(feedItem.publishedAt),
    or(
      lt(normalizedTimestamp(feedItem.receivedAt), receivedAt),
      and(
        eq(normalizedTimestamp(feedItem.receivedAt), receivedAt),
        lt(feedItem.id, current.id),
      ),
    ),
  );
}

function cursorMatchesDestination(
  cursor: ItemPageCursor,
  destination: ItemDestination,
) {
  return (
    cursor.feedId === (destination.feedId ?? null) &&
    cursor.categoryId === (destination.categoryId ?? null) &&
    cursor.uncategorized === (destination.uncategorized ?? false)
  );
}

function normalizedTimestamp(
  column: typeof feedItem.publishedAt | typeof feedItem.receivedAt,
) {
  return sql`date_trunc('milliseconds', ${column})`;
}

/** Joins the owner's own bookmark for the item under consideration, if there is one. */
function buildOwnedBookmarkJoin(ownerId: string) {
  return and(
    eq(bookmark.itemId, feedItem.id),
    eq(bookmark.ownerId, ownerId),
  ) as SQL;
}

const isBookmarkedColumn = sql<boolean>`${bookmark.itemId} is not null`;

/** The instant an item is filed under when it carries no publication date. */
const itemInstant = sql`coalesce(${feedItem.publishedAt}, ${feedItem.receivedAt})`;

function buildSearchRangePredicate({
  from,
  toExclusive,
}: {
  from: Date | null;
  toExclusive: Date | null;
}) {
  return and(
    from ? sql`${itemInstant} >= ${from}` : undefined,
    toExclusive ? sql`${itemInstant} < ${toExclusive}` : undefined,
  );
}

function compareDatesDesc(left: Date | null, right: Date | null) {
  if (left === null || right === null) return 0;
  return right.getTime() - left.getTime();
}

async function findAlias(
  tx: Transaction,
  feedId: string,
  excludedId: string,
  itemUrl: string | null,
  currentFingerprint: string,
  legacyFingerprint: string,
): Promise<(Pick<ExistingItem, "id"> & { reason: MatchReason }) | null> {
  if (itemUrl) {
    const [canonicalUrlMatch] = await tx
      .select({
        id: feedItem.id,
        itemUrl: feedItem.itemUrl,
        identityKind: feedItem.identityKind,
        identityValue: feedItem.identityValue,
      })
      .from(feedItem)
      .where(
        and(
          eq(feedItem.feedId, feedId),
          ne(feedItem.id, excludedId),
          eq(feedItem.itemUrl, itemUrl),
        ),
      )
      .orderBy(asc(feedItem.id))
      .limit(1);
    if (canonicalUrlMatch) return { ...canonicalUrlMatch, reason: "url" };

    const urlCandidates = await tx
      .select({
        id: feedItem.id,
        itemUrl: feedItem.itemUrl,
        identityKind: feedItem.identityKind,
        identityValue: feedItem.identityValue,
      })
      .from(feedItem)
      .where(
        and(
          eq(feedItem.feedId, feedId),
          ne(feedItem.id, excludedId),
          isNotNull(feedItem.itemUrl),
        ),
      )
      .orderBy(asc(feedItem.id));
    const canonicalUrl = normalizeCanonicalUrl(itemUrl);
    const matchingUrl = canonicalUrl
      ? urlCandidates.find(
          (candidate) =>
            candidate?.itemUrl !== null &&
            normalizeCanonicalUrl(candidate?.itemUrl ?? "") === canonicalUrl,
        )
      : undefined;
    if (matchingUrl) {
      return { ...matchingUrl, reason: "url" };
    }
  }

  for (const fingerprint of [currentFingerprint, legacyFingerprint]) {
    const [fingerprintAlias] = await tx
      .select({
        id: feedItem.id,
        identityKind: feedItem.identityKind,
        identityValue: feedItem.identityValue,
      })
      .from(feedItem)
      .where(
        and(
          eq(feedItem.feedId, feedId),
          ne(feedItem.id, excludedId),
          eq(feedItem.identityKind, "fingerprint"),
          eq(feedItem.identityValue, fingerprint),
        ),
      )
      .orderBy(asc(feedItem.id))
      .limit(1);
    if (fingerprintAlias) {
      return {
        ...fingerprintAlias,
        reason:
          fingerprint === currentFingerprint
            ? "current-fingerprint"
            : "legacy-fingerprint",
      };
    }
  }
  return null;
}

function canonicalizeOptional(
  value: string | null,
  sourceUrl: string,
): string | null {
  return value ? normalizeCanonicalUrl(value, sourceUrl) : null;
}
