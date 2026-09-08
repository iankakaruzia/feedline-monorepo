import { and, asc, eq, gt, sql } from "drizzle-orm";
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

export type DigestCandidate = {
  id: string;
  feedId: string;
  categoryId: string | null;
  title: string;
  summary: string | null;
  itemUrl: string | null;
  publishedAt: Date | null;
  receivedAt: Date;
  sourceTitle: string;
  iconUrl: string | null;
  hasContent: boolean;
  isRead: boolean;
  isBookmarked: boolean;
};

export type DigestCategoryTotal = {
  categoryId: string | null;
  name: string | null;
  position: number | null;
  newItemCount: number;
};

export function createDigestRepository(database: Database) {
  return {
    /**
     * Everything the digest needs about one window, in two queries.
     *
     * Selection never takes more than `perSourceCap` items from one source, so
     * the candidate query only ever needs that many rows per feed. A
     * `row_number()` over each feed holds the result at `perSourceCap × feeds`
     * however many hundreds arrived, which is where the "hundreds of new
     * items" case is answered — in the database, not in JavaScript.
     *
     * The counts are the honest totals behind that selection: every "6 of 31"
     * on the page reads from them.
     */
    async listDigestCandidates(input: {
      ownerId: string;
      since: Date;
      perSourceCap: number;
    }): Promise<{
      candidates: DigestCandidate[];
      totals: DigestCategoryTotal[];
    }> {
      const scope = and(
        eq(subscription.ownerId, input.ownerId),
        gt(feedItem.receivedAt, input.since),
      );
      const itemInstant = sql`coalesce(${feedItem.publishedAt}, ${feedItem.receivedAt})`;

      const ranked = database
        .select({
          id: feedItem.id,
          // `subscription.feed_id`, not `feed.id`: two columns named `id` in one
          // subquery projection are ambiguous to reference from outside it.
          feedId: subscription.feedId,
          categoryId: subscription.categoryId,
          title: feedItem.title,
          summary: feedItem.summary,
          itemUrl: feedItem.itemUrl,
          publishedAt: feedItem.publishedAt,
          receivedAt: feedItem.receivedAt,
          sourceTitle:
            sql<string>`coalesce(${subscription.customTitle}, ${feed.title})`.as(
              "source_title",
            ),
          iconUrl: feed.iconUrl,
          hasContent: sql<boolean>`${feedItem.contentHtml} is not null`.as(
            "has_content",
          ),
          isRead: sql<boolean>`coalesce(${itemReadState.isRead}, false)`.as(
            "is_read",
          ),
          isBookmarked: sql<boolean>`${bookmark.itemId} is not null`.as(
            "is_bookmarked",
          ),
          sourceRank: sql<number>`row_number() over (
            partition by ${subscription.feedId}
            order by ${itemInstant} desc, ${feedItem.id} desc
          )`.as("source_rank"),
        })
        .from(subscription)
        .innerJoin(feed, eq(subscription.feedId, feed.id))
        .innerJoin(feedItem, eq(feedItem.feedId, feed.id))
        .leftJoin(
          itemReadState,
          and(
            eq(itemReadState.itemId, feedItem.id),
            eq(itemReadState.ownerId, input.ownerId),
          ),
        )
        .leftJoin(
          bookmark,
          and(
            eq(bookmark.itemId, feedItem.id),
            eq(bookmark.ownerId, input.ownerId),
          ),
        )
        .where(scope)
        .as("ranked");

      const [candidates, totals] = await Promise.all([
        database
          .select({
            id: ranked.id,
            feedId: ranked.feedId,
            categoryId: ranked.categoryId,
            title: ranked.title,
            summary: ranked.summary,
            itemUrl: ranked.itemUrl,
            publishedAt: ranked.publishedAt,
            receivedAt: ranked.receivedAt,
            sourceTitle: ranked.sourceTitle,
            iconUrl: ranked.iconUrl,
            hasContent: ranked.hasContent,
            isRead: ranked.isRead,
            isBookmarked: ranked.isBookmarked,
          })
          .from(ranked)
          .where(sql`${ranked.sourceRank} <= ${input.perSourceCap}`)
          .orderBy(asc(ranked.sourceRank)),
        database
          .select({
            categoryId: subscription.categoryId,
            name: category.name,
            position: category.position,
            newItemCount: sql<number>`count(${feedItem.id})`,
          })
          .from(subscription)
          .innerJoin(feedItem, eq(feedItem.feedId, subscription.feedId))
          .leftJoin(
            category,
            and(
              eq(category.id, subscription.categoryId),
              eq(category.ownerId, input.ownerId),
            ),
          )
          .where(scope)
          .groupBy(subscription.categoryId, category.name, category.position)
          .orderBy(asc(category.position)),
      ]);

      return {
        candidates,
        totals: totals.map((row) => ({
          categoryId: row.categoryId,
          name: row.name,
          position: row.position,
          newItemCount: Number(row.newItemCount),
        })),
      };
    },

    /** Tells an empty digest whether the reader follows anything at all. */
    async countSubscriptions(ownerId: string): Promise<number> {
      const [row] = await database
        .select({ count: sql<number>`count(*)` })
        .from(subscription)
        .where(eq(subscription.ownerId, ownerId));
      return Number(row?.count ?? 0);
    },
  };
}
