import { randomUUID } from "node:crypto";

import { env } from "@feedline-monorepo/env/server";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { createGuestAccountTransferService } from "./index";
import * as schema from "./schema";
import {
  bookmark,
  category,
  feed,
  feedItem,
  itemReadState,
  readingActivity,
  subscription,
  user,
  userPreference,
} from "./schema";

const pool = new Pool({ connectionString: env.DATABASE_URL });
const db = drizzle(pool, { schema });
const ownerIds: string[] = [];
const feedIds: string[] = [];

type SeededScenario = Awaited<ReturnType<typeof seedCollisionScenario>>;

async function createOwner(kind: "guest" | "target") {
  const id = `guest-transfer-${kind}-${randomUUID()}`;
  ownerIds.push(id);
  await db.insert(user).values({
    id,
    name: id,
    email: `${id}@example.test`,
    emailVerified: kind === "target",
    isAnonymous: kind === "guest",
    lastActiveAt: new Date("2026-08-01T00:00:00Z"),
  });
  return id;
}

async function createFeedWithItem(label: string) {
  const feedId = randomUUID();
  const itemId = randomUUID();
  feedIds.push(feedId);
  await db.insert(feed).values({
    id: feedId,
    canonicalUrl: `https://guest-transfer.example/${feedId}`,
    title: `${label} feed`,
  });
  await db.insert(feedItem).values({
    id: itemId,
    feedId,
    identityKind: "guid",
    identityValue: `${label}-${itemId}`,
    title: `${label} item`,
  });
  return { feedId, itemId };
}

async function seedCollisionScenario() {
  const guestOwnerId = await createOwner("guest");
  const targetOwnerId = await createOwner("target");
  const first = await createFeedWithItem("first");
  const second = await createFeedWithItem("second");
  const third = await createFeedWithItem("third");

  const targetNewsId = randomUUID();
  const targetSavedId = randomUUID();
  const targetPendingSportsId = randomUUID();
  const guestTechId = randomUUID();
  const guestNewsId = randomUUID();
  const guestSportsId = randomUUID();
  const guestPendingId = randomUUID();
  const pendingDeleteAt = new Date("2026-09-07T00:00:00Z");
  await db.insert(category).values([
    {
      id: targetNewsId,
      ownerId: targetOwnerId,
      name: "News",
      normalizedName: "news",
      position: 0,
    },
    {
      id: targetSavedId,
      ownerId: targetOwnerId,
      name: "Saved",
      normalizedName: "saved",
      position: 1,
    },
    {
      id: targetPendingSportsId,
      ownerId: targetOwnerId,
      name: "Sports pending deletion",
      normalizedName: "sports",
      position: 2,
      pendingDeleteAt,
    },
    {
      id: guestTechId,
      ownerId: guestOwnerId,
      name: "Technology",
      normalizedName: "technology",
      position: 0,
    },
    {
      id: guestNewsId,
      ownerId: guestOwnerId,
      name: "Latest news",
      normalizedName: "news",
      position: 1,
    },
    {
      id: guestSportsId,
      ownerId: guestOwnerId,
      name: "Sports",
      normalizedName: "sports",
      position: 2,
    },
    {
      id: guestPendingId,
      ownerId: guestOwnerId,
      name: "Later",
      normalizedName: "later",
      position: 3,
      pendingDeleteAt,
    },
  ]);

  const targetDuplicateSubscriptionId = randomUUID();
  await db.insert(subscription).values([
    {
      id: targetDuplicateSubscriptionId,
      ownerId: targetOwnerId,
      feedId: first.feedId,
      categoryId: targetSavedId,
      customTitle: "Target title",
      refreshInterval: 3600,
    },
    {
      ownerId: targetOwnerId,
      feedId: third.feedId,
      categoryId: targetPendingSportsId,
      customTitle: "Target only",
      refreshInterval: 300,
    },
    {
      ownerId: guestOwnerId,
      feedId: first.feedId,
      categoryId: guestTechId,
      customTitle: "Guest title",
      refreshInterval: 900,
    },
    {
      ownerId: guestOwnerId,
      feedId: second.feedId,
      categoryId: guestNewsId,
      customTitle: null,
      refreshInterval: 1800,
    },
  ]);

  const targetReadUpdatedAt = new Date("2026-08-03T12:00:00Z");
  const guestReadAt = new Date("2026-08-03T11:00:00Z");
  await db.insert(itemReadState).values([
    {
      ownerId: targetOwnerId,
      itemId: first.itemId,
      isRead: false,
      readAt: new Date("2026-08-03T10:00:00Z"),
      updatedAt: targetReadUpdatedAt,
    },
    {
      ownerId: guestOwnerId,
      itemId: first.itemId,
      isRead: true,
      readAt: guestReadAt,
      updatedAt: new Date("2026-08-03T11:30:00Z"),
    },
    {
      ownerId: guestOwnerId,
      itemId: second.itemId,
      isRead: true,
      readAt: new Date("2026-08-04T10:00:00Z"),
      updatedAt: new Date("2026-08-04T10:00:00Z"),
    },
  ]);

  await db.insert(bookmark).values([
    { ownerId: targetOwnerId, itemId: first.itemId },
    { ownerId: guestOwnerId, itemId: first.itemId },
    { ownerId: guestOwnerId, itemId: second.itemId },
  ]);

  const collidingIdempotencyKey = randomUUID();
  const targetActivityId = randomUUID();
  const guestActivityId = randomUUID();
  await db.insert(readingActivity).values([
    {
      id: targetActivityId,
      ownerId: targetOwnerId,
      itemId: first.itemId,
      feedId: first.feedId,
      categoryId: targetSavedId,
      eventType: "read",
      occurredAt: new Date("2026-08-03T10:00:00Z"),
      idempotencyKey: collidingIdempotencyKey,
    },
    {
      ownerId: guestOwnerId,
      itemId: first.itemId,
      feedId: first.feedId,
      categoryId: guestTechId,
      eventType: "read",
      occurredAt: new Date("2026-08-03T11:00:00Z"),
      idempotencyKey: collidingIdempotencyKey,
    },
    {
      id: guestActivityId,
      ownerId: guestOwnerId,
      itemId: second.itemId,
      feedId: second.feedId,
      categoryId: guestNewsId,
      eventType: "reading_duration",
      occurredAt: new Date("2026-08-04T10:00:00Z"),
      durationMs: 45_000,
      idempotencyKey: randomUUID(),
    },
  ]);

  await db.insert(userPreference).values([
    { ownerId: targetOwnerId },
    {
      ownerId: guestOwnerId,
      layout: "compact",
      refreshInterval: 600,
      timezone: "America/Sao_Paulo",
      revision: 3,
    },
  ]);

  return {
    guestOwnerId,
    targetOwnerId,
    targetNewsId,
    targetSavedId,
    targetPendingSportsId,
    guestTechId,
    guestNewsId,
    guestSportsId,
    guestPendingId,
    pendingDeleteAt,
    targetDuplicateSubscriptionId,
    targetActivityId,
    guestActivityId,
    guestReadAt,
    targetReadUpdatedAt,
    canonicalFeedIds: [first.feedId, second.feedId, third.feedId]
      .map(String)
      .sort(),
    canonicalItemIds: [first.itemId, second.itemId, third.itemId]
      .map(String)
      .sort(),
    first,
    second,
    third,
  };
}

async function expectNoGuestPrivateRows(guestOwnerId: string) {
  const counts = await Promise.all([
    db.select().from(category).where(eq(category.ownerId, guestOwnerId)),
    db
      .select()
      .from(subscription)
      .where(eq(subscription.ownerId, guestOwnerId)),
    db
      .select()
      .from(itemReadState)
      .where(eq(itemReadState.ownerId, guestOwnerId)),
    db.select().from(bookmark).where(eq(bookmark.ownerId, guestOwnerId)),
    db
      .select()
      .from(readingActivity)
      .where(eq(readingActivity.ownerId, guestOwnerId)),
    db
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, guestOwnerId)),
  ]);
  expect(counts.map((rows) => rows.length)).toEqual([0, 0, 0, 0, 0, 0]);
}

async function snapshotOwners(ownerIdsToRead: string[]) {
  const freshPool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    const snapshot: Record<string, unknown[]> = {};
    for (const [tableName, primaryKeyOrder] of [
      ["category", "id"],
      ["subscription", "id"],
      ["item_read_state", "owner_id, item_id"],
      ["bookmark", "owner_id, item_id"],
      ["reading_activity", "id"],
      ["user_preference", "owner_id"],
    ] as const) {
      snapshot[tableName] = (
        await freshPool.query(
          `SELECT * FROM ${tableName} WHERE owner_id = ANY($1::text[]) ORDER BY ${primaryKeyOrder}`,
          [ownerIdsToRead],
        )
      ).rows;
    }
    snapshot.user = (
      await freshPool.query(
        'SELECT * FROM "user" WHERE id = ANY($1::text[]) ORDER BY id',
        [ownerIdsToRead],
      )
    ).rows;
    return snapshot;
  } finally {
    await freshPool.end();
  }
}

describe("guest account transfer persistence", () => {
  it("merges every private table without changing canonical rows or deleting the guest user", async () => {
    const seeded = await seedCollisionScenario();
    const canonicalFeedIdsBefore = (await db.select({ id: feed.id }).from(feed))
      .map((row) => row.id)
      .filter((id) => seeded.canonicalFeedIds.includes(id))
      .sort();
    const canonicalItemIdsBefore = (
      await db.select({ id: feedItem.id }).from(feedItem)
    )
      .map((row) => row.id)
      .filter((id) => seeded.canonicalItemIds.includes(id))
      .sort();

    await createGuestAccountTransferService(db).transfer({
      guestOwnerId: seeded.guestOwnerId,
      targetOwnerId: seeded.targetOwnerId,
    });

    await expectNoGuestPrivateRows(seeded.guestOwnerId);
    expect(
      await db.select().from(user).where(eq(user.id, seeded.guestOwnerId)),
    ).toHaveLength(1);
    expect(
      (await db.select({ id: feed.id }).from(feed))
        .map((row) => row.id)
        .filter((id) => seeded.canonicalFeedIds.includes(id))
        .sort(),
    ).toEqual(canonicalFeedIdsBefore);
    expect(
      (await db.select({ id: feedItem.id }).from(feedItem))
        .map((row) => row.id)
        .filter((id) => seeded.canonicalItemIds.includes(id))
        .sort(),
    ).toEqual(canonicalItemIdsBefore);

    const targetCategories = await db
      .select()
      .from(category)
      .where(eq(category.ownerId, seeded.targetOwnerId));
    expect(
      targetCategories
        .map(({ id, normalizedName, position }) => ({
          id,
          normalizedName,
          position,
        }))
        .sort((left, right) => left.position - right.position),
    ).toEqual([
      { id: seeded.targetNewsId, normalizedName: "news", position: 0 },
      { id: seeded.targetSavedId, normalizedName: "saved", position: 1 },
      { id: seeded.guestTechId, normalizedName: "technology", position: 2 },
      { id: seeded.guestSportsId, normalizedName: "sports", position: 3 },
      { id: seeded.guestPendingId, normalizedName: "later", position: 4 },
    ]);
    expect(
      targetCategories.find((item) => item.id === seeded.guestSportsId)
        ?.pendingDeleteAt,
    ).toBeNull();
    expect(
      targetCategories.find((item) => item.id === seeded.guestPendingId)
        ?.pendingDeleteAt,
    ).toEqual(seeded.pendingDeleteAt);
    expect(
      targetCategories.some((item) => item.id === seeded.targetPendingSportsId),
    ).toBe(false);

    const [mergedSubscription] = await db
      .select()
      .from(subscription)
      .where(
        and(
          eq(subscription.ownerId, seeded.targetOwnerId),
          eq(subscription.feedId, seeded.first.feedId),
        ),
      );
    expect(mergedSubscription).toMatchObject({
      id: seeded.targetDuplicateSubscriptionId,
      categoryId: seeded.guestTechId,
      customTitle: "Guest title",
      refreshInterval: 900,
    });
    const [movedSubscription] = await db
      .select()
      .from(subscription)
      .where(
        and(
          eq(subscription.ownerId, seeded.targetOwnerId),
          eq(subscription.feedId, seeded.second.feedId),
        ),
      );
    expect(movedSubscription?.categoryId).toBe(seeded.targetNewsId);
    const [targetOnlySubscription] = await db
      .select()
      .from(subscription)
      .where(
        and(
          eq(subscription.ownerId, seeded.targetOwnerId),
          eq(subscription.feedId, seeded.third.feedId),
        ),
      );
    expect(targetOnlySubscription?.categoryId).toBeNull();

    const [mergedReadState] = await db
      .select()
      .from(itemReadState)
      .where(
        and(
          eq(itemReadState.ownerId, seeded.targetOwnerId),
          eq(itemReadState.itemId, seeded.first.itemId),
        ),
      );
    expect(mergedReadState).toMatchObject({
      isRead: true,
      readAt: seeded.guestReadAt,
      updatedAt: seeded.targetReadUpdatedAt,
    });
    expect(
      await db
        .select()
        .from(bookmark)
        .where(eq(bookmark.ownerId, seeded.targetOwnerId)),
    ).toHaveLength(2);

    const targetActivities = await db
      .select()
      .from(readingActivity)
      .where(eq(readingActivity.ownerId, seeded.targetOwnerId));
    expect(targetActivities).toHaveLength(2);
    expect(targetActivities.map((row) => row.id)).toContain(
      seeded.targetActivityId,
    );
    expect(targetActivities).toContainEqual(
      expect.objectContaining({
        id: seeded.guestActivityId,
        categoryId: seeded.targetNewsId,
      }),
    );

    const [targetPreference] = await db
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, seeded.targetOwnerId));
    expect(targetPreference).toMatchObject({
      layout: "compact",
      refreshInterval: 600,
      timezone: "America/Sao_Paulo",
      revision: 1,
    });
    const [targetUser] = await db
      .select()
      .from(user)
      .where(eq(user.id, seeded.targetOwnerId));
    expect(targetUser?.lastActiveAt.getTime()).toBeGreaterThan(
      new Date("2026-08-01T00:00:00Z").getTime(),
    );
    expect(targetUser?.lastActiveAt).toEqual(targetPreference?.updatedAt);
    expect(mergedSubscription?.updatedAt).toEqual(targetUser?.lastActiveAt);
    expect(
      targetCategories.find((item) => item.id === seeded.guestTechId)
        ?.updatedAt,
    ).toEqual(targetUser?.lastActiveAt);
  });

  it("keeps a non-default target preference and moves guest data into an otherwise empty target", async () => {
    const guestOwnerId = await createOwner("guest");
    const targetOwnerId = await createOwner("target");
    const item = await createFeedWithItem("empty-target");
    await db
      .insert(bookmark)
      .values({ ownerId: guestOwnerId, itemId: item.itemId });
    await db.insert(userPreference).values([
      { ownerId: guestOwnerId, layout: "split", timezone: "Asia/Tokyo" },
      { ownerId: targetOwnerId, layout: "compact" },
    ]);

    await createGuestAccountTransferService(db).transfer({
      guestOwnerId,
      targetOwnerId,
    });

    expect(
      await db
        .select()
        .from(bookmark)
        .where(eq(bookmark.ownerId, targetOwnerId)),
    ).toHaveLength(1);
    const [preference] = await db
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, targetOwnerId));
    expect(preference?.layout).toBe("compact");
    expect(preference?.timezone).toBe("UTC");
    expect(preference?.revision).toBe(1);
    await expectNoGuestPrivateRows(guestOwnerId);
  });

  it("rejects a registered source and an anonymous target after owner locking", async () => {
    const registeredSourceId = await createOwner("target");
    const registeredTargetId = await createOwner("target");
    await expect(
      createGuestAccountTransferService(db).transfer({
        guestOwnerId: registeredSourceId,
        targetOwnerId: registeredTargetId,
      }),
    ).rejects.toThrow("Guest owner must be anonymous");

    const guestSourceId = await createOwner("guest");
    const guestTargetId = await createOwner("guest");
    await expect(
      createGuestAccountTransferService(db).transfer({
        guestOwnerId: guestSourceId,
        targetOwnerId: guestTargetId,
      }),
    ).rejects.toThrow("Target owner must be registered");
  });

  it("serializes concurrent transfers when preference rows are initially missing", async () => {
    const firstGuestOwnerId = await createOwner("guest");
    const secondGuestOwnerId = await createOwner("guest");
    const targetOwnerId = await createOwner("target");
    const first = await createFeedWithItem("concurrent-first");
    const second = await createFeedWithItem("concurrent-second");
    await db.insert(bookmark).values([
      { ownerId: firstGuestOwnerId, itemId: first.itemId },
      { ownerId: secondGuestOwnerId, itemId: second.itemId },
    ]);
    const service = createGuestAccountTransferService(db);

    await Promise.all([
      service.transfer({
        guestOwnerId: firstGuestOwnerId,
        targetOwnerId,
      }),
      service.transfer({
        guestOwnerId: secondGuestOwnerId,
        targetOwnerId,
      }),
    ]);

    expect(
      await db
        .select()
        .from(bookmark)
        .where(eq(bookmark.ownerId, targetOwnerId)),
    ).toHaveLength(2);
    const [targetPreference] = await db
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, targetOwnerId));
    expect(targetPreference?.revision).toBe(2);
    await expectNoGuestPrivateRows(firstGuestOwnerId);
    await expectNoGuestPrivateRows(secondGuestOwnerId);
  });

  for (const step of ["categories", "activity", "preferences"] as const) {
    it(`rolls back both owners from a fresh connection after ${step}`, async () => {
      const seeded: SeededScenario = await seedCollisionScenario();
      const ownerPair = [seeded.guestOwnerId, seeded.targetOwnerId];
      const before = await snapshotOwners(ownerPair);
      const service = createGuestAccountTransferService(db, {
        afterStep(completedStep) {
          if (completedStep === step) throw new Error(`stop after ${step}`);
        },
      });

      await expect(
        service.transfer({
          guestOwnerId: seeded.guestOwnerId,
          targetOwnerId: seeded.targetOwnerId,
        }),
      ).rejects.toThrow(`stop after ${step}`);

      expect(await snapshotOwners(ownerPair)).toEqual(before);
    });
  }
});

afterAll(async () => {
  for (const ownerId of ownerIds) {
    await db.delete(user).where(eq(user.id, ownerId));
  }
  for (const feedId of feedIds) {
    await db.delete(feed).where(eq(feed.id, feedId));
  }
  await pool.end();
});
