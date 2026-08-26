import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { createDb } from ".";
import { createNavigationRepository } from "./navigation-repository";
import {
  category,
  feed,
  feedItem,
  itemReadState,
  subscription,
  user,
} from "./schema";

const db = createDb();
const ownerId = `per33-owner-${randomUUID()}`;
const otherOwnerId = `per33-other-${randomUUID()}`;
const categoryId = randomUUID();
const feedId = randomUUID();
const subscriptionId = randomUUID();

describe("navigation repository", () => {
  afterEach(async () => {
    await db.delete(user).where(eq(user.id, ownerId));
    await db.delete(user).where(eq(user.id, otherOwnerId));
    await db.delete(feed).where(eq(feed.id, feedId));
  });

  it("counts owner items and unread states without crossing owners", async () => {
    await db.insert(user).values([
      {
        id: ownerId,
        name: "PER-33 owner",
        email: `${ownerId}@example.test`,
        emailVerified: true,
      },
      {
        id: otherOwnerId,
        name: "PER-33 other",
        email: `${otherOwnerId}@example.test`,
        emailVerified: true,
      },
    ]);
    await db.insert(category).values({
      id: categoryId,
      ownerId,
      name: "Reading",
      normalizedName: "reading",
      position: 0,
    });
    await db.insert(feed).values({
      id: feedId,
      canonicalUrl: `https://per33.example/${feedId}`,
      title: "PER-33 feed",
    });
    await db.insert(subscription).values([
      { id: subscriptionId, ownerId, feedId, categoryId },
      { ownerId: otherOwnerId, feedId },
    ]);
    const items = [1, 2, 3].map((index) => ({
      id: randomUUID(),
      feedId,
      identityKind: "guid" as const,
      identityValue: `item-${index}`,
      title: `Item ${index}`,
    }));
    await db.insert(feedItem).values(items);
    await db.insert(itemReadState).values({
      ownerId,
      itemId: items[0]?.id ?? "",
      isRead: true,
      readAt: new Date(),
    });

    const snapshot = await createNavigationRepository(db).getSnapshot(ownerId);

    expect(snapshot.total).toEqual({ itemCount: 3, unreadCount: 2 });
    expect(snapshot.categories[0]).toMatchObject({
      itemCount: 3,
      unreadCount: 2,
      feeds: [{ subscriptionId, itemCount: 3, unreadCount: 2 }],
    });
  });

  it("reassigns a subscription and returns counts from the new category", async () => {
    await db.insert(user).values({
      id: ownerId,
      name: "PER-33 owner",
      email: `${ownerId}@example.test`,
      emailVerified: true,
    });
    await db.insert(category).values({
      id: categoryId,
      ownerId,
      name: "Reading",
      normalizedName: "reading",
      position: 0,
    });
    await db.insert(feed).values({
      id: feedId,
      canonicalUrl: `https://per33.example/${feedId}`,
      title: "PER-33 feed",
    });
    await db
      .insert(subscription)
      .values({ id: subscriptionId, ownerId, feedId });

    const snapshot = await createNavigationRepository(
      db,
    ).assignSubscriptionCategory(ownerId, subscriptionId, categoryId);

    expect(snapshot.categories[0]?.feeds[0]?.categoryId).toBe(categoryId);
    expect(snapshot.uncategorized.feeds).toHaveLength(0);
  });
});
