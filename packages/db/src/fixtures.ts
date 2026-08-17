import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import dotenv from "dotenv";
import { and, eq, inArray, like, sql } from "drizzle-orm";

import {
  bookmark,
  category,
  feed,
  feedItem,
  itemReadState,
  readingActivity,
  subscription,
  user,
} from "./schema";

dotenv.config({
  path: resolve(process.cwd(), "../../tests/fixtures/ci-server.env"),
});

const ownerId = "per24-fixture-owner";
const guestId = "per24-fixture-guest";
const feedCount = 100;
const itemsPerFeed = 100;

export async function seedPer24Fixtures() {
  const { db } = await import(".");

  await db.transaction(async (tx) => {
    await tx.delete(user).where(eq(user.id, ownerId));
    await tx.delete(user).where(eq(user.id, guestId));
    await tx.execute(sql`
      DELETE FROM feed
      WHERE canonical_url LIKE 'https://fixtures.example/%'
        AND NOT EXISTS (
          SELECT 1 FROM subscription
          WHERE subscription.feed_id = feed.id
        )
    `);

    await tx.insert(user).values({
      id: ownerId,
      name: "PER-24 Fixture Owner",
      email: "per24-fixture-owner@example.test",
      emailVerified: true,
      isAnonymous: false,
    });
    await tx.insert(user).values({
      id: guestId,
      name: "PER-24 Fixture Guest",
      email: "per24-fixture-guest@example.test",
      emailVerified: false,
      isAnonymous: true,
    });

    const categories = Array.from({ length: 5 }, (_, index) => ({
      id: randomUUID(),
      ownerId,
      name: `Category ${index + 1}`,
      normalizedName: `category-${index + 1}`,
      position: index + 1,
    }));
    const guestCategory = {
      id: randomUUID(),
      ownerId: guestId,
      name: "Guest Discovery",
      normalizedName: "guest-discovery",
      position: 1,
    };
    await tx.insert(category).values([...categories, guestCategory]);

    const feeds = Array.from({ length: feedCount }, (_, index) => ({
      id: randomUUID(),
      canonicalUrl: `https://fixtures.example/feed-${index + 1}.xml`,
      title: `Fixture Feed ${index + 1}`,
      description: `PER-24 fixture feed ${index + 1}`,
      siteUrl: `https://fixtures.example/site-${index + 1}`,
      nextFetchAt: new Date(),
    }));
    await tx.insert(feed).values(feeds).onConflictDoNothing();

    const fixtureFeeds = (
      await tx
        .select()
        .from(feed)
        .where(like(feed.canonicalUrl, "https://fixtures.example/%"))
    ).sort((left, right) =>
      left.canonicalUrl.localeCompare(right.canonicalUrl),
    );
    const firstFixtureFeed = fixtureFeeds[0];
    if (!firstFixtureFeed) {
      throw new Error("Fixture feed creation returned no feeds");
    }

    await tx.insert(subscription).values(
      fixtureFeeds.map((currentFeed, index) => ({
        ownerId,
        feedId: currentFeed.id,
        categoryId: categories[index % categories.length]?.id,
      })),
    );
    await tx.insert(subscription).values({
      ownerId: guestId,
      feedId: firstFixtureFeed.id,
      categoryId: guestCategory.id,
    });

    const items = fixtureFeeds.flatMap((currentFeed, feedIndex) =>
      Array.from({ length: itemsPerFeed }, (_, itemIndex) => ({
        id: randomUUID(),
        feedId: currentFeed.id,
        identityKind:
          itemIndex % 3 === 0
            ? ("guid" as const)
            : itemIndex % 3 === 1
              ? ("url" as const)
              : ("fingerprint" as const),
        identityValue: `fixture-${feedIndex + 1}-${itemIndex + 1}`,
        title: `Fixture article ${itemIndex + 1} from feed ${feedIndex + 1}`,
        summary:
          "A realistic searchable fixture article for PER-24 query plans.",
        itemUrl: `https://fixtures.example/articles/${feedIndex + 1}/${itemIndex + 1}`,
        publishedAt:
          itemIndex % 25 === 0
            ? null
            : new Date(Date.now() - itemIndex * 86_400_000),
      })),
    );

    for (let offset = 0; offset < items.length; offset += 500) {
      await tx
        .insert(feedItem)
        .values(items.slice(offset, offset + 500))
        .onConflictDoNothing();
    }

    const persistedItems = (
      await tx
        .select()
        .from(feedItem)
        .where(
          and(
            inArray(
              feedItem.feedId,
              fixtureFeeds.map((currentFeed) => currentFeed.id),
            ),
            like(feedItem.identityValue, "fixture-%"),
          ),
        )
    ).sort((left, right) =>
      left.identityValue.localeCompare(right.identityValue),
    );

    const savedItems = persistedItems.filter((_, index) => index % 20 === 0);
    await tx
      .insert(bookmark)
      .values(savedItems.map((item) => ({ ownerId, itemId: item.id })));
    await tx.insert(itemReadState).values(
      persistedItems
        .filter((_, index) => index % 4 === 0)
        .map((item) => ({
          ownerId,
          itemId: item.id,
          isRead: true,
          readAt: new Date(),
        })),
    );
    await tx.insert(readingActivity).values(
      persistedItems
        .filter((_, index) => index % 10 === 0)
        .map((item, index) => ({
          ownerId,
          itemId: item.id,
          feedId: item.feedId,
          categoryId: categories[index % categories.length]?.id,
          eventType: "read" as const,
          occurredAt: new Date(),
          idempotencyKey: randomUUID(),
        })),
    );
  });

  return { ownerId, feeds: feedCount, items: feedCount * itemsPerFeed };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = await seedPer24Fixtures();
  console.log(JSON.stringify(result));
}
