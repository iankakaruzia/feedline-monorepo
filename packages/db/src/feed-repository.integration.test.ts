import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from ".";
import { createFeedRepository } from "./feed-repository";
import {
  bookmark,
  feedItem,
  itemReadState,
  subscription,
  user,
} from "./schema";

const repository = createFeedRepository(db);

describe("feed repository", () => {
  it("deduplicates canonical feeds and preserves subscription and item state", async () => {
    const ownerId = `per29-${randomUUID()}`;
    const sourceUrl = "https://Example.test:443/feeds/./main.xml#top";
    const feedUrl = "https://example.test/article?id=1#comments";
    const first = parsedFeed("First title", "guid-1", feedUrl);
    const second = parsedFeed(
      "Updated title",
      "unstable-guid",
      "HTTPS://EXAMPLE.TEST:443/article?id=1#new",
    );

    await db.insert(user).values({
      id: ownerId,
      name: "PER-29 test",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });

    const firstResult = await repository.upsertFeed({
      ownerId,
      sourceUrl,
      parsedFeed: first,
      customTitle: "My feed",
      refreshInterval: 123,
    });
    const [firstItem] = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstResult.feedId));
    if (!firstItem) throw new Error("Expected first item");

    await db.insert(bookmark).values({ ownerId, itemId: firstItem.id });
    await db.insert(itemReadState).values({
      ownerId,
      itemId: firstItem.id,
      isRead: true,
      readAt: new Date(),
    });

    const secondResult = await repository.upsertFeed({
      ownerId,
      sourceUrl: "https://example.test/feeds/main.xml",
      parsedFeed: second,
      customTitle: "Must not replace this",
      refreshInterval: 999,
    });

    expect(secondResult).toMatchObject({
      feedId: firstResult.feedId,
      insertedCount: 0,
      updatedCount: 1,
    });

    const [savedItem] = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstResult.feedId));
    const [savedSubscription] = await db
      .select()
      .from(subscription)
      .where(
        and(
          eq(subscription.ownerId, ownerId),
          eq(subscription.feedId, firstResult.feedId),
        ),
      );

    expect(savedItem).toMatchObject({
      id: firstItem.id,
      identityKind: "guid",
      identityValue: "guid-1",
      title: "Updated title",
      itemUrl: "https://example.test/article?id=1",
    });
    expect(savedSubscription).toMatchObject({
      customTitle: "My feed",
      refreshInterval: 123,
    });
    await expect(
      db
        .select()
        .from(bookmark)
        .where(
          and(eq(bookmark.ownerId, ownerId), eq(bookmark.itemId, firstItem.id)),
        ),
    ).resolves.toHaveLength(1);
    await expect(
      db
        .select()
        .from(itemReadState)
        .where(
          and(
            eq(itemReadState.ownerId, ownerId),
            eq(itemReadState.itemId, firstItem.id),
          ),
        ),
    ).resolves.toHaveLength(1);

    await db.delete(user).where(eq(user.id, ownerId));
  });
});

function parsedFeed(title: string, identity: string, url: string) {
  return {
    format: "rss2" as const,
    title: "Test feed",
    description: null,
    siteUrl: null,
    iconUrl: null,
    entries: [
      {
        identity,
        identityKind:
          identity === "guid-1" ? ("guid" as const) : ("fingerprint" as const),
        url,
        title,
        author: null,
        publishedAt: null,
        summary: "Summary",
        contentHtml: "<p>Content</p>",
      },
    ],
    diagnostics: [],
  };
}

afterAll(async () => {
  await db.$client.end();
});
