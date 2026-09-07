import { and, desc, eq, lt, or, type SQL, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import {
  decodeSavedCursor,
  encodeSavedCursor,
  fingerprintSavedScope,
  resolveSavedAt,
  type SavedCursor,
  type SavedSort,
  savedItemsInputSchema,
} from "./bookmark-pagination";
import { buildSearchTerms } from "./item-search";
import {
  buildExcerptHeadline,
  buildHighlightSource,
  buildPlainText,
  buildSearchQuerySql,
  buildWholeHeadline,
} from "./item-search-sql";
import type * as schema from "./schema";
import {
  bookmark,
  feed,
  feedItem,
  itemReadState,
  subscription,
} from "./schema";

type Database = NodePgDatabase<typeof schema>;

/** The instant an item is filed under when it carries no publication date. */
const itemInstant = sql`coalesce(${feedItem.publishedAt}, ${feedItem.receivedAt})`;

/**
 * Both orders are strict keyset, never offset: the saved sort rides
 * `bookmark_owner_created_idx` directly, and the published sort orders a set already
 * bounded to one reader's bookmarks. Timestamps are truncated to milliseconds so the
 * comparison matches what the cursor round-tripped through JSON.
 */
const savedInstant = sql`date_trunc('milliseconds', ${bookmark.createdAt})`;
const publishedInstant = sql`date_trunc('milliseconds', ${itemInstant})`;

function buildSavedCursorPredicate(
  cursor: SavedCursor | null,
  sort: SavedSort,
): SQL | undefined {
  if (!cursor) return undefined;

  const [column, value] =
    sort === "saved"
      ? ([savedInstant, new Date(cursor.savedAt)] as const)
      : ([publishedInstant, new Date(cursor.sortedAt)] as const);

  return or(
    lt(column, value),
    and(eq(column, value), lt(bookmark.itemId, cursor.itemId)),
  );
}

export function createBookmarkRepository(database: Database) {
  return {
    /**
     * One page of the reader's saved items.
     *
     * Deliberately scoped by the bookmark rather than by a live subscription: the
     * feed removal dialog promises that saved articles survive unsubscribing, and a
     * bookmark row is itself proof of ownership. The subscription join is left outer
     * only so a custom source title still wins where one exists.
     */
    async listSaved(ownerId: string, input: unknown = {}) {
      const page = savedItemsInputSchema.parse(input);
      const query = page.query?.trim() ?? "";
      const fingerprint = fingerprintSavedScope({
        sort: page.sort,
        query,
      });
      const cursor = page.cursor
        ? decodeSavedCursor(page.cursor, fingerprint)
        : null;

      const searchQuery = query
        ? buildSearchQuerySql(buildSearchTerms(query))
        : null;

      // A query with no lexemes — punctuation alone — can match nothing, so it is
      // answered without a round trip. The saved count still has to be truthful.
      if (query && !searchQuery) {
        return {
          items: [],
          nextCursor: null,
          savedCount: await countSaved(database, ownerId),
          matchCount: 0,
        };
      }

      const scope = and(
        eq(bookmark.ownerId, ownerId),
        searchQuery
          ? sql`${feedItem.searchVector} @@ ${searchQuery}`
          : undefined,
      );

      const titleHighlight = searchQuery
        ? buildWholeHeadline(buildHighlightSource(feedItem.title), searchQuery)
        : buildPlainText(feedItem.title);
      const summaryHighlight = searchQuery
        ? buildExcerptHeadline(feedItem.summary, searchQuery)
        : buildPlainText(feedItem.summary);

      const [rows, countRows] = await Promise.all([
        database
          .select({
            id: feedItem.id,
            feedId: feed.id,
            title: feedItem.title,
            titleHighlight,
            summaryHighlight,
            itemUrl: feedItem.itemUrl,
            publishedAt: feedItem.publishedAt,
            receivedAt: feedItem.receivedAt,
            savedAt: bookmark.createdAt,
            sourceTitle: sql<string>`coalesce(${subscription.customTitle}, ${feed.title})`,
            iconUrl: feed.iconUrl,
            hasContent: sql<boolean>`${feedItem.contentHtml} is not null`,
            isRead: sql<boolean>`coalesce(${itemReadState.isRead}, false)`,
            isBookmarked: sql<boolean>`true`,
          })
          .from(bookmark)
          .innerJoin(feedItem, eq(feedItem.id, bookmark.itemId))
          .innerJoin(feed, eq(feed.id, feedItem.feedId))
          .leftJoin(
            subscription,
            and(
              eq(subscription.feedId, feed.id),
              eq(subscription.ownerId, ownerId),
            ),
          )
          .leftJoin(
            itemReadState,
            and(
              eq(itemReadState.itemId, feedItem.id),
              eq(itemReadState.ownerId, ownerId),
            ),
          )
          .where(and(scope, buildSavedCursorPredicate(cursor, page.sort)))
          .orderBy(
            desc(page.sort === "saved" ? savedInstant : publishedInstant),
            desc(bookmark.itemId),
          )
          .limit(page.limit + 1),
        database
          .select({
            savedCount: sql<number>`count(*)`,
            matchCount: searchQuery
              ? sql<number>`count(*) filter (where ${feedItem.searchVector} @@ ${searchQuery})`
              : sql<number>`count(*)`,
          })
          .from(bookmark)
          .innerJoin(feedItem, eq(feedItem.id, bookmark.itemId))
          .where(eq(bookmark.ownerId, ownerId)),
      ]);

      const hasNextPage = rows.length > page.limit;
      const items = hasNextPage ? rows.slice(0, page.limit) : rows;
      const lastItem = items.at(-1);

      return {
        items,
        nextCursor:
          hasNextPage && lastItem
            ? encodeSavedCursor({
                savedAt: lastItem.savedAt.toISOString(),
                sortedAt: (
                  lastItem.publishedAt ?? lastItem.receivedAt
                ).toISOString(),
                itemId: lastItem.id,
                fingerprint,
              })
            : null,
        savedCount: Number(countRows[0]?.savedCount ?? 0),
        matchCount: Number(countRows[0]?.matchCount ?? 0),
      };
    },

    /**
     * Saves or removes one bookmark.
     *
     * Saving requires a live subscription, the same ownership probe read state runs,
     * so a reader can only save what their own feeds delivered. Removing does not, so
     * an item saved before unsubscribing is still theirs to discard. Both halves are
     * idempotent, which is what makes a double click harmless.
     */
    async setBookmark(input: {
      ownerId: string;
      itemId: string;
      bookmarked: boolean;
      savedAt?: string;
    }) {
      return database.transaction(async (tx) => {
        let savedAt: Date | null = null;

        if (input.bookmarked) {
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

          const createdAt = resolveSavedAt(input.savedAt, new Date());
          await tx
            .insert(bookmark)
            .values({
              ownerId: input.ownerId,
              itemId: input.itemId,
              createdAt,
            })
            .onConflictDoNothing({
              target: [bookmark.ownerId, bookmark.itemId],
            });

          const [saved] = await tx
            .select({ createdAt: bookmark.createdAt })
            .from(bookmark)
            .where(
              and(
                eq(bookmark.ownerId, input.ownerId),
                eq(bookmark.itemId, input.itemId),
              ),
            )
            .limit(1);
          savedAt = saved?.createdAt ?? createdAt;
        } else {
          const [removed] = await tx
            .delete(bookmark)
            .where(
              and(
                eq(bookmark.ownerId, input.ownerId),
                eq(bookmark.itemId, input.itemId),
              ),
            )
            .returning({ createdAt: bookmark.createdAt });
          savedAt = removed?.createdAt ?? null;
        }

        return {
          itemId: input.itemId,
          bookmarked: input.bookmarked,
          savedAt,
          savedCount: await countSaved(tx, input.ownerId),
        };
      });
    },

    async countSaved(ownerId: string) {
      return countSaved(database, ownerId);
    },
  };
}

type Queryable = Pick<Database, "select">;

async function countSaved(database: Queryable, ownerId: string) {
  const [row] = await database
    .select({ total: sql<number>`count(*)` })
    .from(bookmark)
    .where(eq(bookmark.ownerId, ownerId));
  return Number(row?.total ?? 0);
}
