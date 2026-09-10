import { randomUUID } from "node:crypto";

import { createLegacyItemFingerprint } from "@feedline-monorepo/feed-ingestion";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { db } from ".";
import { createFeedRepository } from "./feed-repository";
import {
  bookmark,
  category,
  feed,
  feedItem,
  itemReadState,
  subscription,
  user,
} from "./schema";

const repository = createFeedRepository(db);

describe("feed repository", () => {
  it("keeps guest seeding idempotent under concurrent entry", async () => {
    const ownerId = `per46-concurrent-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-46 concurrent guest",
      email: `${ownerId}@example.test`,
      emailVerified: false,
      isAnonymous: true,
    });
    const seed = guestSeed();

    const results = await Promise.all([
      repository.seedGuestFeeds({ ownerId, ...seed }),
      repository.seedGuestFeeds({ ownerId, ...seed }),
    ]);

    expect(results[0]).toHaveLength(19);
    expect(results[1]).toHaveLength(19);
    const categories = await db
      .select({ name: category.name, position: category.position })
      .from(category)
      .where(eq(category.ownerId, ownerId))
      .orderBy(asc(category.position));
    expect(categories).toHaveLength(5);
    expect(new Set(results.flat()).size).toBe(19);
  });

  it("does not reset existing feed cache schedules on guest re-entry", async () => {
    const ownerId = `per46-cache-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-46 cached guest",
      email: `${ownerId}@example.test`,
      emailVerified: false,
      isAnonymous: true,
    });
    const seed = guestSeed();
    await repository.seedGuestFeeds({ ownerId, ...seed });
    const before = await db
      .select({ nextFetchAt: feed.nextFetchAt })
      .from(feed)
      .where(eq(feed.canonicalUrl, seed.feeds[0]?.feedUrl ?? ""));
    await new Promise((resolve) => setTimeout(resolve, 5));
    await repository.seedGuestFeeds({ ownerId, ...seed });
    const after = await db
      .select({ nextFetchAt: feed.nextFetchAt })
      .from(feed)
      .where(eq(feed.canonicalUrl, seed.feeds[0]?.feedUrl ?? ""));

    expect(after[0]?.nextFetchAt).toEqual(before[0]?.nextFetchAt);
  });

  it("recognizes a renamed seeded category when seeding again", async () => {
    const ownerId = `per46-renamed-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-46 renamed guest",
      email: `${ownerId}@example.test`,
      emailVerified: false,
      isAnonymous: true,
    });
    const seed = guestSeed();
    await repository.seedGuestFeeds({ ownerId, ...seed });
    const [original] = await db
      .select({ id: category.id })
      .from(category)
      .where(and(eq(category.ownerId, ownerId), eq(category.name, "One")));
    if (!original) throw new Error("Expected seeded category");

    await db.$client.query(
      "UPDATE category SET name = $1, normalized_name = $2 WHERE id = $3",
      ["Reading", "reading", original.id],
    );
    await repository.seedGuestFeeds({ ownerId, ...seed });

    const categories = await db
      .select({ id: category.id, name: category.name })
      .from(category)
      .where(eq(category.ownerId, ownerId));
    expect(categories).toHaveLength(5);
    expect(categories.map((current) => current.name)).toContain("Reading");
    expect(categories.map((current) => current.name)).not.toContain("One");

    const [firstSubscription] = await db
      .select({ categoryId: subscription.categoryId })
      .from(subscription)
      .innerJoin(feed, eq(subscription.feedId, feed.id))
      .where(
        and(
          eq(subscription.ownerId, ownerId),
          eq(feed.canonicalUrl, seed.feeds[0]?.feedUrl ?? ""),
        ),
      );
    expect(firstSubscription?.categoryId).toBe(original.id);
  });

  it("updates the exact identity when URL and fingerprint aliases target other rows", async () => {
    const ownerId = `per29-exact-${randomUUID()}`;
    const refreshedTitle = "Exact refreshed";
    const fingerprint = createLegacyItemFingerprint(
      refreshedTitle,
      "Summary",
      "<p>Content</p>",
    );
    await db.insert(user).values({
      id: ownerId,
      name: "PER-29 exact identity test",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });

    const firstResult = await repository.upsertFeed({
      ownerId,
      sourceUrl: "https://example.test/exact-feed.xml",
      parsedFeed: parsedFeedWithEntries([
        parsedEntry(
          "exact-guid",
          "https://example.test/exact",
          "guid",
          "Old exact",
        ),
        parsedEntry(
          "https://example.test/article#comments",
          "https://example.test/article#comments",
          "url",
        ),
        parsedEntry(fingerprint, null, "fingerprint", refreshedTitle),
      ]),
    });
    const [exactBefore] = await db
      .select()
      .from(feedItem)
      .where(
        and(
          eq(feedItem.feedId, firstResult.feedId),
          eq(feedItem.identityValue, "exact-guid"),
        ),
      );
    if (!exactBefore) throw new Error("Expected exact identity fixture");
    const itemsBefore = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstResult.feedId));
    expect(itemsBefore).toHaveLength(3);
    expect(new Set(itemsBefore.map((item) => item.id)).size).toBe(3);
    expect(
      itemsBefore.filter(
        (item) => item.itemUrl === "https://example.test/article",
      ),
    ).toHaveLength(1);
    expect(
      itemsBefore.filter(
        (item) =>
          item.identityKind === "fingerprint" &&
          item.identityValue === fingerprint,
      ),
    ).toHaveLength(1);

    const result = await repository.upsertFeed({
      ownerId,
      sourceUrl: "https://example.test/exact-feed.xml#fragment",
      parsedFeed: parsedFeedWithEntries([
        parsedEntry(
          "exact-guid",
          "HTTPS://EXAMPLE.TEST:443/article",
          "guid",
          refreshedTitle,
          fingerprint,
        ),
      ]),
    });

    expect(result).toMatchObject({
      feedId: firstResult.feedId,
      insertedCount: 0,
      updatedCount: 1,
    });
    const items = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstResult.feedId));
    expect(items).toHaveLength(3);
    expect(items.find((item) => item.id === exactBefore.id)).toMatchObject({
      identityKind: "guid",
      identityValue: "exact-guid",
      itemUrl: "https://example.test/article",
    });
    expect(items.find((item) => item.identityKind === "url")).toMatchObject({
      identityValue: "https://example.test/article",
      title: "https://example.test/article#comments",
    });
    expect(
      items.find((item) => item.identityValue === fingerprint),
    ).toMatchObject({
      title: refreshedTitle,
      itemUrl: null,
    });

    await db.delete(user).where(eq(user.id, ownerId));
  });

  it("matches noncanonical stored URL aliases without changing the stable row", async () => {
    const ownerId = `per29-legacy-url-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-29 stored URL test",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });

    const firstResult = await repository.upsertFeed({
      ownerId,
      sourceUrl: "https://example.test/stored-url-feed.xml",
      parsedFeed: parsedFeed(
        "Stable",
        "stable-guid",
        "https://example.test/article",
      ),
    });
    const [stableItem] = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstResult.feedId));
    if (!stableItem) throw new Error("Expected stored URL fixture");
    await db
      .update(feedItem)
      .set({ itemUrl: "HTTPS://EXAMPLE.TEST:443/article#legacy" })
      .where(eq(feedItem.id, stableItem.id));

    await repository.upsertFeed({
      ownerId,
      sourceUrl: "https://example.test/stored-url-feed.xml",
      parsedFeed: parsedFeed(
        "Refreshed",
        "new-guid",
        "https://example.test/article",
      ),
    });

    const items = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstResult.feedId));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: stableItem.id,
      identityValue: "stable-guid",
      title: "Refreshed",
      itemUrl: "https://example.test/article",
    });

    await db.delete(user).where(eq(user.id, ownerId));
  });

  it("promotes a legacy fingerprint alias and updates it on the next refresh", async () => {
    const ownerId = `per29-legacy-promotion-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-29 legacy promotion test",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });

    const sourceUrl = `https://example.test/legacy-promotion-feed-${randomUUID()}.xml`;
    const legacyFingerprint = createLegacyItemFingerprint(
      "Legacy title",
      "Summary",
      "<p>Content</p>",
    );
    const legacyEntry = parsedEntry(
      legacyFingerprint,
      null,
      "fingerprint",
      "Legacy title",
    );
    const firstResult = await repository.upsertFeed({
      ownerId,
      sourceUrl,
      parsedFeed: parsedFeedWithEntries([legacyEntry]),
    });
    const [legacyItem] = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstResult.feedId));
    if (!legacyItem) throw new Error("Expected legacy item fixture");

    const currentEntry = parsedEntry(
      "current-guid",
      null,
      "guid",
      "Current title",
      legacyFingerprint,
    );
    const firstRefresh = await repository.upsertFeed({
      ownerId,
      sourceUrl,
      parsedFeed: parsedFeedWithEntries([currentEntry]),
    });

    expect(firstRefresh).toMatchObject({
      insertedCount: 0,
      updatedCount: 1,
    });
    const [promotedItem] = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstResult.feedId));
    expect(promotedItem).toMatchObject({
      id: legacyItem.id,
      identityKind: "guid",
      identityValue: "current-guid",
      title: "Current title",
    });

    const secondRefresh = await repository.upsertFeed({
      ownerId,
      sourceUrl,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry(
          "current-guid",
          null,
          "guid",
          "Current title after refresh",
          legacyFingerprint,
        ),
      ]),
    });

    expect(secondRefresh).toMatchObject({
      insertedCount: 0,
      updatedCount: 1,
    });
    const items = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstResult.feedId));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: legacyItem.id,
      identityKind: "guid",
      identityValue: "current-guid",
      title: "Current title after refresh",
    });

    await db.delete(user).where(eq(user.id, ownerId));
  });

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
    expect(savedSubscription).toMatchObject({ customTitle: "My feed" });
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

  it("serializes concurrent upserts for one canonical feed", async () => {
    const ownerId = `per29-concurrent-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-29 concurrent test",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });

    const sourceUrl = "https://example.test/concurrent-feed.xml#fragment";
    const stableResult = await repository.upsertFeed({
      ownerId,
      sourceUrl,
      parsedFeed: parsedFeed(
        "Stable title",
        "stable-guid",
        "https://example.test/concurrent-item",
      ),
    });
    const [stableItem] = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, stableResult.feedId));
    if (!stableItem) throw new Error("Expected stable item fixture");

    const results = await Promise.all([
      repository.upsertFeed({
        ownerId,
        sourceUrl,
        parsedFeed: parsedFeed(
          "Concurrent title A",
          "concurrent-guid-a",
          "HTTPS://EXAMPLE.TEST:443/concurrent-item#one",
        ),
      }),
      repository.upsertFeed({
        ownerId,
        sourceUrl,
        parsedFeed: parsedFeed(
          "Concurrent title B",
          "concurrent-guid-b",
          "https://example.test/concurrent-item#two",
        ),
      }),
    ]);

    expect(results[0]?.feedId).toBe(results[1]?.feedId);
    const items = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, stableResult.feedId));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: stableItem.id,
      identityKind: "guid",
      identityValue: "stable-guid",
    });

    await db.delete(user).where(eq(user.id, ownerId));
  });

  it("edits subscriptions and retains owner state when removing the last subscription", async () => {
    const ownerId = `per35-${randomUUID()}`;
    const secondOwnerId = `per35-second-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-35 test",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });
    await db.insert(user).values({
      id: secondOwnerId,
      name: "PER-35 second owner test",
      email: `${secondOwnerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });

    const result = await repository.upsertFeed({
      ownerId,
      sourceUrl: "https://example.test/per35.xml",
      parsedFeed: parsedFeed(
        "Original feed",
        "per35-item",
        "https://example.test/per35-item",
      ),
      customTitle: "Original subscription",
    });
    const [item] = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, result.feedId));
    if (!item) throw new Error("Expected PER-35 item");
    await repository.upsertFeed({
      ownerId: secondOwnerId,
      sourceUrl: "https://example.test/per35.xml",
      parsedFeed: parsedFeed(
        "Original feed",
        "per35-item",
        "https://example.test/per35-item",
      ),
    });
    await db.insert(bookmark).values({ ownerId, itemId: item.id });
    await db.insert(itemReadState).values({
      ownerId,
      itemId: item.id,
      isRead: true,
      readAt: new Date(),
    });

    await expect(
      repository.updateSubscription({
        ownerId,
        subscriptionId:
          (await repository.listSubscriptions(ownerId))[0]?.id ?? "",
        customTitle: "Edited subscription",
        categoryId: null,
      }),
    ).resolves.toMatchObject({ customTitle: "Edited subscription" });

    const [subscriptionRow] = await repository.listSubscriptions(ownerId);
    if (!subscriptionRow) throw new Error("Expected PER-35 subscription");
    await expect(
      repository.removeSubscription(ownerId, subscriptionRow.id),
    ).resolves.toMatchObject({ feedId: result.feedId, orphaned: false });

    await expect(
      db.select().from(subscription).where(eq(subscription.ownerId, ownerId)),
    ).resolves.toHaveLength(0);
    await expect(
      db.select().from(feedItem).where(eq(feedItem.id, item.id)),
    ).resolves.toHaveLength(1);
    await expect(
      db
        .select()
        .from(bookmark)
        .where(
          and(eq(bookmark.ownerId, ownerId), eq(bookmark.itemId, item.id)),
        ),
    ).resolves.toHaveLength(1);
    await expect(
      db
        .select()
        .from(itemReadState)
        .where(
          and(
            eq(itemReadState.ownerId, ownerId),
            eq(itemReadState.itemId, item.id),
          ),
        ),
    ).resolves.toHaveLength(1);
    await expect(
      db
        .select({ orphanedAt: feed.orphanedAt })
        .from(feed)
        .where(eq(feed.id, result.feedId)),
    ).resolves.toMatchObject([{ orphanedAt: null }]);

    const [secondSubscription] =
      await repository.listSubscriptions(secondOwnerId);
    if (!secondSubscription)
      throw new Error("Expected second PER-35 subscription");
    await expect(
      repository.removeSubscription(secondOwnerId, secondSubscription.id),
    ).resolves.toMatchObject({ feedId: result.feedId, orphaned: true });

    await db.delete(user).where(eq(user.id, ownerId));
    await db.delete(user).where(eq(user.id, secondOwnerId));
  });

  it("marks a feed orphaned when concurrent removals remove its final subscriptions", async () => {
    const ownerIds = [
      `per35-concurrent-a-${randomUUID()}`,
      `per35-concurrent-b-${randomUUID()}`,
    ];
    for (const ownerId of ownerIds) {
      await db.insert(user).values({
        id: ownerId,
        name: "PER-35 concurrent test",
        email: `${ownerId}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      });
    }

    const sourceUrl = "https://example.test/per35-concurrent.xml";
    const results = await Promise.all(
      ownerIds.map((ownerId) =>
        repository.upsertFeed({
          ownerId,
          sourceUrl,
          parsedFeed: parsedFeed(
            "Concurrent feed",
            "per35-concurrent-item",
            "https://example.test/per35-concurrent-item",
          ),
        }),
      ),
    );
    const feedId = results[0]?.feedId;
    if (!feedId) throw new Error("Expected concurrent feed");
    const subscriptions = await Promise.all(
      ownerIds.map((ownerId) => repository.listSubscriptions(ownerId)),
    );

    await Promise.all(
      subscriptions.map(([subscriptionRow], index) => {
        if (!subscriptionRow)
          throw new Error("Expected concurrent subscription");
        const ownerId = ownerIds[index];
        if (!ownerId) throw new Error("Expected concurrent owner");
        return repository.removeSubscription(ownerId, subscriptionRow.id);
      }),
    );

    await expect(
      db
        .select({ orphanedAt: feed.orphanedAt })
        .from(feed)
        .where(eq(feed.id, feedId)),
    ).resolves.toMatchObject([{ orphanedAt: expect.any(Date) }]);

    for (const ownerId of ownerIds) {
      await db.delete(user).where(eq(user.id, ownerId));
    }
  });

  it("lists mixed subscriptions with stable cursors and owner-scoped read state", async () => {
    const ownerId = `per41-${randomUUID()}`;
    const otherOwnerId = `per41-other-${randomUUID()}`;
    for (const id of [ownerId, otherOwnerId]) {
      await db.insert(user).values({
        id,
        name: "PER-41 test",
        email: `${id}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      });
    }

    const firstFeed = await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per41-a-${randomUUID()}.xml`,
      customTitle: "Design Desk",
      parsedFeed: parsedFeedWithEntries([
        parsedEntry(
          "per41-latest",
          "https://example.test/per41-latest",
          "guid",
          "Latest article",
          undefined,
          "2026-08-26T12:00:00.000Z",
        ),
        parsedEntry(
          "per41-undated",
          "https://example.test/per41-undated",
          "guid",
          "Undated article",
        ),
      ]),
    });
    await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per41-b-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry(
          "per41-middle",
          "https://example.test/per41-middle",
          "guid",
          "Middle article",
          undefined,
          "2026-08-25T12:00:00.000Z",
        ),
      ]),
    });
    await repository.upsertFeed({
      ownerId: otherOwnerId,
      sourceUrl: `https://example.test/per41-other-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry(
          "per41-private",
          "https://example.test/per41-private",
          "guid",
          "Private article",
          undefined,
          "2026-08-27T12:00:00.000Z",
        ),
      ]),
    });

    const storedItems = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, firstFeed.feedId));
    const latest = storedItems.find((item) => item.publishedAt !== null);
    if (!latest) throw new Error("Expected PER-41 item");
    const undated = storedItems.find(
      (item) => item.identityValue === "per41-undated",
    );
    if (!undated) throw new Error("Expected PER-41 undated item");
    await db
      .update(feedItem)
      .set({ contentHtml: null })
      .where(eq(feedItem.id, undated.id));
    await db.insert(itemReadState).values({
      ownerId,
      itemId: latest.id,
      isRead: true,
      readAt: new Date(),
    });

    const firstPage = await repository.listItems(ownerId, { limit: 2 });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.items.map((item) => item.title)).toEqual([
      "Latest article",
      "Middle article",
    ]);
    expect(firstPage.items[0]).toMatchObject({
      sourceTitle: "Design Desk",
      isRead: true,
      hasContent: true,
    });
    expect(firstPage.items[0]).not.toHaveProperty("contentHtml");

    const secondPage = await repository.listItems(ownerId, {
      cursor: firstPage.nextCursor ?? undefined,
      limit: 2,
    });
    expect(secondPage.items.map((item) => item.title)).toEqual([
      "Undated article",
    ]);
    expect(secondPage.items[0]).toMatchObject({ hasContent: false });
    expect(secondPage.nextCursor).toBeNull();
    expect(
      new Set([...firstPage.items, ...secondPage.items].map((item) => item.id))
        .size,
    ).toBe(3);

    await db.delete(user).where(eq(user.id, ownerId));
    await db.delete(user).where(eq(user.id, otherOwnerId));
  });

  it("returns sanitized article details only to subscribed owners", async () => {
    const ownerId = `per38-detail-${randomUUID()}`;
    const otherOwnerId = `per38-detail-other-${randomUUID()}`;
    await db.insert(user).values([
      {
        id: ownerId,
        name: "PER-38 detail owner",
        email: `${ownerId}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      },
      {
        id: otherOwnerId,
        name: "PER-38 detail other owner",
        email: `${otherOwnerId}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      },
    ]);

    const sourceUrl = `https://example.test/per38-detail-${randomUUID()}.xml`;
    const result = await repository.upsertFeed({
      ownerId,
      sourceUrl,
      customTitle: "My source",
      parsedFeed: parsedFeedWithEntries([
        parsedEntry(
          "per38-detail-item",
          "https://example.test/per38-detail-item",
          "guid",
          "Detail article",
        ),
      ]),
    });
    await repository.upsertFeed({
      ownerId: otherOwnerId,
      sourceUrl: `https://example.test/per38-other-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per38-other-item", null, "guid", "Other article"),
      ]),
    });
    const [item] = await db
      .select()
      .from(feedItem)
      .where(eq(feedItem.feedId, result.feedId));
    if (!item) throw new Error("Expected PER-38 detail item");
    await db
      .update(feed)
      .set({ iconUrl: "https://example.test/icon.png" })
      .where(eq(feed.id, result.feedId));
    await db
      .update(feedItem)
      .set({
        author: "Author",
        contentHtml:
          '<p>Safe</p><script>alert("evil")</script><p onclick="alert(1)">Still safe</p><img src="/hero.png">',
      })
      .where(eq(feedItem.id, item.id));

    await expect(repository.getItem(ownerId, item.id)).resolves.toMatchObject({
      id: item.id,
      title: "Detail article",
      contentHtml:
        '<p>Safe</p><p>Still safe</p><img src="https://example.test/hero.png" alt="" width="640" height="360" loading="lazy" />',
      author: "Author",
      itemUrl: "https://example.test/per38-detail-item",
      publishedAt: null,
      receivedAt: expect.any(Date),
      sourceTitle: "My source",
      sourceUrl: expect.stringContaining("per38-detail-"),
      iconUrl: "https://example.test/icon.png",
    });
    await expect(repository.getItem(otherOwnerId, item.id)).resolves.toBeNull();
    await expect(
      repository.getItem(ownerId, "00000000-0000-4000-8000-000000000099"),
    ).resolves.toBeNull();

    await db.delete(user).where(eq(user.id, ownerId));
    await db.delete(user).where(eq(user.id, otherOwnerId));
  });

  it("filters items by feed and category with counts before pagination", async () => {
    const ownerId = `per39-${randomUUID()}`;
    const otherOwnerId = `per39-other-${randomUUID()}`;
    const categoryId = randomUUID();
    await db.insert(user).values([
      {
        id: ownerId,
        name: "PER-39 owner",
        email: `${ownerId}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      },
      {
        id: otherOwnerId,
        name: "PER-39 other owner",
        email: `${otherOwnerId}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      },
    ]);
    await db.insert(category).values({
      id: categoryId,
      ownerId,
      name: "Reading",
      normalizedName: "reading",
      position: 0,
    });

    await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per39-category-${randomUUID()}.xml`,
      categoryId,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per39-category-a", null, "guid", "Category A"),
        parsedEntry("per39-category-b", null, "guid", "Category B"),
      ]),
    });
    const uncategorized = await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per39-feed-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per39-feed-a", null, "guid", "Feed A"),
      ]),
    });
    await repository.upsertFeed({
      ownerId: otherOwnerId,
      sourceUrl: `https://example.test/per39-private-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per39-private", null, "guid", "Private"),
      ]),
    });

    const categoryItems = await repository.listItems(ownerId, {
      categoryId,
      limit: 1,
    });
    expect(categoryItems.itemCount).toBe(2);
    expect(categoryItems.unreadCount).toBe(2);
    expect(categoryItems.items).toHaveLength(1);
    const categoryNextPage = await repository.listItems(ownerId, {
      categoryId,
      cursor: categoryItems.nextCursor,
      limit: 1,
    });
    expect(categoryNextPage.items).toHaveLength(1);
    expect(categoryNextPage.itemCount).toBe(2);

    const [feedItemToRead] = await db
      .select({ id: feedItem.id })
      .from(feedItem)
      .where(eq(feedItem.feedId, uncategorized.feedId));
    if (!feedItemToRead) throw new Error("Expected PER-39 feed item");
    await db.insert(itemReadState).values({
      ownerId,
      itemId: feedItemToRead.id,
      isRead: true,
      readAt: new Date(),
    });

    const feedItems = await repository.listItems(ownerId, {
      feedId: uncategorized.feedId,
    });
    expect(feedItems.items.map((item) => item.title)).toEqual(["Feed A"]);
    expect(feedItems.itemCount).toBe(1);
    expect(feedItems.unreadCount).toBe(0);

    const allItems = await repository.listItems(ownerId);
    expect(allItems.itemCount).toBe(3);
    expect(allItems.unreadCount).toBe(2);

    await expect(
      repository.listItems(ownerId, {
        feedId: uncategorized.feedId,
        cursor: categoryItems.nextCursor,
      }),
    ).rejects.toThrow("Invalid item cursor");

    await db.delete(user).where(eq(user.id, ownerId));
    await db.delete(user).where(eq(user.id, otherOwnerId));
  });

  it("reads uncategorized feeds as a destination of their own", async () => {
    const ownerId = `per73-${randomUUID()}`;
    const otherOwnerId = `per73-other-${randomUUID()}`;
    const categoryId = randomUUID();
    await db.insert(user).values([
      {
        id: ownerId,
        name: "PER-73 owner",
        email: `${ownerId}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      },
      {
        id: otherOwnerId,
        name: "PER-73 other owner",
        email: `${otherOwnerId}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      },
    ]);
    await db.insert(category).values({
      id: categoryId,
      ownerId,
      name: "Filed",
      normalizedName: "filed",
      position: 0,
    });

    await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per73-filed-${randomUUID()}.xml`,
      categoryId,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per73-filed-a", null, "guid", "Filed A"),
      ]),
    });
    const unfiled = await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per73-unfiled-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per73-unfiled-a", null, "guid", "Unfiled A"),
        parsedEntry("per73-unfiled-b", null, "guid", "Unfiled B"),
      ]),
    });
    // Another owner's unfiled feed, which is uncategorized for them and
    // invisible here.
    await repository.upsertFeed({
      ownerId: otherOwnerId,
      sourceUrl: `https://example.test/per73-private-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per73-private", null, "guid", "Private"),
      ]),
    });

    const page = await repository.listItems(ownerId, { uncategorized: true });
    expect(page.items.map((item) => item.title).toSorted()).toEqual([
      "Unfiled A",
      "Unfiled B",
    ]);
    expect(page.itemCount).toBe(2);
    expect(page.unreadCount).toBe(2);
    expect(page.items.every((item) => item.feedId === unfiled.feedId)).toBe(
      true,
    );

    const allItems = await repository.listItems(ownerId);
    expect(allItems.itemCount).toBe(3);

    await db.delete(user).where(eq(user.id, ownerId));
    await db.delete(user).where(eq(user.id, otherOwnerId));
  });

  it("reads a feed whose category is being deleted as uncategorized", async () => {
    const ownerId = `per73-pending-${randomUUID()}`;
    const categoryId = randomUUID();
    await db.insert(user).values({
      id: ownerId,
      name: "PER-73 pending delete owner",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });
    await db.insert(category).values({
      id: categoryId,
      ownerId,
      name: "Going away",
      normalizedName: "going away",
      position: 0,
    });
    await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per73-pending-${randomUUID()}.xml`,
      categoryId,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per73-pending-a", null, "guid", "Pending A"),
      ]),
    });

    // While the category still exists it is a category, not an absence.
    await expect(
      repository.listItems(ownerId, { uncategorized: true }),
    ).resolves.toMatchObject({ itemCount: 0 });

    // The sidebar stops listing a category the moment delete is pressed and
    // counts its feeds under Uncategorized, so the destination has to hold the
    // same rows the count above it claims.
    await db
      .update(category)
      .set({ pendingDeleteAt: new Date() })
      .where(eq(category.id, categoryId));

    const page = await repository.listItems(ownerId, { uncategorized: true });
    expect(page.items.map((item) => item.title)).toEqual(["Pending A"]);
    expect(page.itemCount).toBe(1);

    await db.delete(user).where(eq(user.id, ownerId));
  });

  it("refuses a cursor that crosses between all items and uncategorized", async () => {
    const ownerId = `per73-cursor-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-73 cursor owner",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });
    await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per73-cursor-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per73-cursor-a", null, "guid", "Cursor A"),
        parsedEntry("per73-cursor-b", null, "guid", "Cursor B"),
      ]),
    });

    const allItems = await repository.listItems(ownerId, { limit: 1 });
    const uncategorized = await repository.listItems(ownerId, {
      uncategorized: true,
      limit: 1,
    });
    expect(allItems.nextCursor).not.toBeNull();
    expect(uncategorized.nextCursor).not.toBeNull();

    // The two destinations happen to hold the same rows here, which is exactly
    // when a silently-accepted cursor would go unnoticed.
    await expect(
      repository.listItems(ownerId, {
        uncategorized: true,
        cursor: allItems.nextCursor,
      }),
    ).rejects.toThrow("Invalid item cursor");
    await expect(
      repository.listItems(ownerId, { cursor: uncategorized.nextCursor }),
    ).rejects.toThrow("Invalid item cursor");

    await db.delete(user).where(eq(user.id, ownerId));
  });

  it("marks the uncategorized scope as read and leaves filed feeds alone", async () => {
    const ownerId = `per73-mark-${randomUUID()}`;
    const categoryId = randomUUID();
    await db.insert(user).values({
      id: ownerId,
      name: "PER-73 mark all owner",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });
    await db.insert(category).values({
      id: categoryId,
      ownerId,
      name: "Filed",
      normalizedName: "filed",
      position: 0,
    });
    await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per73-mark-filed-${randomUUID()}.xml`,
      categoryId,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per73-mark-filed", null, "guid", "Mark Filed"),
      ]),
    });
    await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per73-mark-unfiled-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per73-mark-unfiled", null, "guid", "Mark Unfiled"),
      ]),
    });

    const marked = await repository.markAllAsRead({
      ownerId,
      uncategorized: true,
    });
    expect(marked.changedCount).toBe(1);

    await expect(
      repository.listItems(ownerId, { uncategorized: true }),
    ).resolves.toMatchObject({ unreadCount: 0 });
    await expect(
      repository.listItems(ownerId, { categoryId }),
    ).resolves.toMatchObject({ unreadCount: 1 });

    await repository.undoReadState({
      ownerId,
      operationId: marked.operationId ?? "",
    });
    await expect(
      repository.listItems(ownerId, { uncategorized: true }),
    ).resolves.toMatchObject({ unreadCount: 1 });

    await db.delete(user).where(eq(user.id, ownerId));
  });

  it("returns newer and older items only within the active scope", async () => {
    const ownerId = `per40-navigation-${randomUUID()}`;
    const categoryId = randomUUID();
    await db.insert(user).values({
      id: ownerId,
      name: "PER-40 navigation test",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });
    await db.insert(category).values({
      id: categoryId,
      ownerId,
      name: "Reading",
      normalizedName: "reading",
      position: 0,
    });

    const result = await repository.upsertFeed({
      ownerId,
      categoryId,
      sourceUrl: `https://example.test/per40-navigation-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry(
          "per40-newer",
          null,
          "guid",
          "Newer article",
          undefined,
          "2026-08-27T12:00:00.000Z",
        ),
        parsedEntry(
          "per40-newest",
          null,
          "guid",
          "Newest article",
          undefined,
          "2026-08-28T12:00:00.000Z",
        ),
        parsedEntry(
          "per40-current",
          null,
          "guid",
          "Current article",
          undefined,
          "2026-08-26T12:00:00.000Z",
        ),
        parsedEntry(
          "per40-older",
          null,
          "guid",
          "Older article",
          undefined,
          "2026-08-25T12:00:00.000Z",
        ),
      ]),
    });
    const storedItems = await db
      .select({ id: feedItem.id, title: feedItem.title })
      .from(feedItem)
      .where(eq(feedItem.feedId, result.feedId));
    const current = storedItems.find(
      (item) => item.title === "Current article",
    );
    if (!current) throw new Error("Expected PER-40 current item");

    const navigation = await repository.getItemNavigation(ownerId, {
      itemId: current.id,
      categoryId,
    });
    expect(navigation).not.toBeNull();
    expect(navigation?.previous?.id).toBe(
      storedItems.find((item) => item.title === "Newer article")?.id,
    );
    expect(navigation?.next?.id).toBe(
      storedItems.find((item) => item.title === "Older article")?.id,
    );
    const newer = storedItems.find((item) => item.title === "Newer article");
    const newest = storedItems.find((item) => item.title === "Newest article");
    const older = storedItems.find((item) => item.title === "Older article");
    if (!newer || !newest || !older)
      throw new Error("Expected PER-40 boundary items");
    await expect(
      repository.getItemNavigation(ownerId, {
        itemId: newest.id,
        categoryId,
      }),
    ).resolves.toMatchObject({ previous: null });
    await expect(
      repository.getItemNavigation(ownerId, {
        itemId: older.id,
        categoryId,
      }),
    ).resolves.toMatchObject({ next: null });

    await db.delete(user).where(eq(user.id, ownerId));
  });

  it("does not skip rows when received timestamps differ below millisecond precision", async () => {
    const ownerId = `per41-precision-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-41 precision test",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });

    const result = await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per41-precision-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per41-precision-a", null, "guid", "Precision A"),
        parsedEntry("per41-precision-b", null, "guid", "Precision B"),
      ]),
    });
    const storedItems = await db
      .select({ id: feedItem.id, identityValue: feedItem.identityValue })
      .from(feedItem)
      .where(eq(feedItem.feedId, result.feedId));
    const first = storedItems.find(
      (item) => item.identityValue === "per41-precision-a",
    );
    const second = storedItems.find(
      (item) => item.identityValue === "per41-precision-b",
    );
    if (!first || !second) throw new Error("Expected precision fixtures");
    await db.execute(
      sql`update feed_item set received_at = '2026-08-26 12:00:00.000100+00'::timestamptz where id = ${first.id}`,
    );
    await db.execute(
      sql`update feed_item set received_at = '2026-08-26 12:00:00.000200+00'::timestamptz where id = ${second.id}`,
    );

    const firstPage = await repository.listItems(ownerId, { limit: 1 });
    const secondPage = await repository.listItems(ownerId, {
      cursor: firstPage.nextCursor ?? undefined,
      limit: 1,
    });
    expect(
      new Set([...firstPage.items, ...secondPage.items].map((item) => item.id)),
    ).toEqual(new Set([first.id, second.id]));

    await db.delete(user).where(eq(user.id, ownerId));
  });

  it("persists scoped read state and only undoes items changed by a bulk action", async () => {
    const ownerId = `per36-${randomUUID()}`;
    const otherOwnerId = `per36-other-${randomUUID()}`;
    const categoryId = randomUUID();
    await db.insert(user).values([
      {
        id: ownerId,
        name: "PER-36 owner",
        email: `${ownerId}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      },
      {
        id: otherOwnerId,
        name: "PER-36 other owner",
        email: `${otherOwnerId}@example.test`,
        emailVerified: true,
        isAnonymous: false,
      },
    ]);
    await db.insert(category).values({
      id: categoryId,
      ownerId,
      name: "Reading",
      normalizedName: "reading",
      position: 0,
    });

    const categorized = await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per36-category-${randomUUID()}.xml`,
      categoryId,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per36-category-a", null, "guid", "Category A"),
        parsedEntry("per36-category-b", null, "guid", "Category B"),
      ]),
    });
    const uncategorized = await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per36-feed-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per36-feed-a", null, "guid", "Feed A"),
      ]),
    });
    await repository.upsertFeed({
      ownerId: otherOwnerId,
      sourceUrl: `https://example.test/per36-other-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per36-other-a", null, "guid", "Other A"),
      ]),
    });

    const categoryBefore = await repository.listItems(ownerId, { categoryId });
    expect(categoryBefore.unreadCount).toBe(2);
    const categoryResult = await repository.markAllAsRead({
      ownerId,
      categoryId,
    });
    expect(categoryResult.changedCount).toBe(2);
    expect(
      (await repository.listItems(ownerId, { categoryId })).unreadCount,
    ).toBe(0);
    expect((await repository.listItems(otherOwnerId)).unreadCount).toBe(1);

    const singleItemId = (
      await repository.listItems(ownerId, { feedId: uncategorized.feedId })
    ).items[0]?.id;
    if (!singleItemId) throw new Error("Expected PER-36 item");
    await expect(
      repository.setItemReadState({
        ownerId,
        itemId: singleItemId,
        isRead: true,
      }),
    ).resolves.toMatchObject({ itemId: singleItemId, isRead: true });
    expect(
      (await repository.listItems(ownerId, { feedId: uncategorized.feedId }))
        .unreadCount,
    ).toBe(0);

    const undoResult = await repository.undoReadState({
      ownerId,
      operationId: categoryResult.operationId ?? "",
    });
    expect(undoResult.restoredCount).toBe(2);
    expect((await repository.listItems(ownerId)).unreadCount).toBe(2);

    await db.delete(user).where(eq(user.id, ownerId));
    await db.delete(user).where(eq(user.id, otherOwnerId));
    void categorized;
  });

  it("preserves a concurrent single-item read when undoing the bulk operation", async () => {
    const ownerId = `per36-concurrent-${randomUUID()}`;
    await db.insert(user).values({
      id: ownerId,
      name: "PER-36 concurrent owner",
      email: `${ownerId}@example.test`,
      emailVerified: true,
      isAnonymous: false,
    });
    const feedResult = await repository.upsertFeed({
      ownerId,
      sourceUrl: `https://example.test/per36-concurrent-${randomUUID()}.xml`,
      parsedFeed: parsedFeedWithEntries([
        parsedEntry("per36-concurrent-a", null, "guid", "Concurrent A"),
        parsedEntry("per36-concurrent-b", null, "guid", "Concurrent B"),
      ]),
    });
    const initial = await repository.listItems(ownerId, {
      feedId: feedResult.feedId,
    });
    const targetItem = initial.items[0];
    if (!targetItem) throw new Error("Expected concurrent PER-36 item");

    const [bulkResult] = await Promise.all([
      repository.markAllAsRead({ ownerId }),
      repository.setItemReadState({
        ownerId,
        itemId: targetItem.id,
        isRead: true,
      }),
    ]);
    expect(bulkResult.operationId).not.toBeNull();
    await repository.undoReadState({
      ownerId,
      operationId: bulkResult.operationId ?? "",
    });

    const afterUndo = await repository.listItems(ownerId, {
      feedId: feedResult.feedId,
    });
    expect(
      afterUndo.items.find((item) => item.id === targetItem.id)?.isRead,
    ).toBe(true);
    expect(afterUndo.unreadCount).toBe(1);

    await db.delete(user).where(eq(user.id, ownerId));
  });
});

function guestSeed() {
  const categories = ["One", "Two", "Three", "Four", "Five"].map((name) => ({
    name,
  }));
  const feeds = Array.from({ length: 19 }, (_, index) => ({
    title: `Guest Feed ${index + 1}`,
    feedUrl: `https://per46.example/feed-${index + 1}.xml`,
    siteUrl: "https://per46.example",
    description: "Guest feed",
    categoryName: categories[index % categories.length]?.name ?? "One",
  }));
  return { categories, feeds };
}

function parsedFeed(title: string, identity: string, url: string) {
  return parsedFeedWithEntries([parsedEntry(identity, url, "guid", title)]);
}

function parsedFeedWithEntries(entries: ReturnType<typeof parsedEntry>[]) {
  return {
    format: "rss2" as const,
    title: "Test feed",
    description: null,
    siteUrl: null,
    iconUrl: null,
    entries,
    diagnostics: [],
  };
}

function parsedEntry(
  identity: string,
  url: string | null,
  identityKind: "guid" | "url" | "fingerprint" = "guid",
  title = identity,
  legacyFingerprint?: string,
  publishedAt?: string,
) {
  return {
    identity,
    identityKind,
    url,
    title,
    author: null,
    publishedAt: publishedAt ? new Date(publishedAt) : null,
    summary: "Summary",
    contentHtml: "<p>Content</p>",
    ...(legacyFingerprint ? { legacyFingerprint } : {}),
  };
}

afterAll(async () => {
  await db.$client.end();
});
