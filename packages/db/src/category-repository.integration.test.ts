import { randomUUID } from "node:crypto";

import { env } from "@feedline-monorepo/env/server";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createCategoryRepository } from "./category-repository";
import * as schema from "./schema";
import { category, feed, subscription, user, userPreference } from "./schema";

const pool = new Pool({ connectionString: env.DATABASE_URL });
const db = drizzle(pool, { schema });
const repository = createCategoryRepository(db);
const owners: string[] = [];
const feeds: string[] = [];

async function createOwner() {
  const ownerId = `category-repository-${randomUUID()}`;
  owners.push(ownerId);
  await db.insert(user).values({
    id: ownerId,
    name: ownerId,
    email: `${ownerId}@example.test`,
    emailVerified: true,
  });
  return ownerId;
}

async function createFeed() {
  const feedId = randomUUID();
  feeds.push(feedId);
  await db.insert(feed).values({
    id: feedId,
    canonicalUrl: `https://category-repository.example/${feedId}`,
    title: "Category repository feed",
  });
  return feedId;
}

function currentOwner() {
  const ownerId = owners.at(-1);
  if (!ownerId) throw new Error("Expected an integration test owner");
  return ownerId;
}

describe("category repository persistence", () => {
  beforeEach(async () => {
    await createOwner();
  });

  it("persists category names and dense order across a new database handle", async () => {
    const ownerId = currentOwner();
    await repository.create(ownerId, "Later", "later");
    await repository.create(ownerId, "Earlier", "earlier");

    const secondPool = new Pool({ connectionString: env.DATABASE_URL });
    const secondDb = drizzle(secondPool, { schema });
    const categories = await secondDb
      .select()
      .from(category)
      .where(eq(category.ownerId, ownerId))
      .orderBy(asc(category.position));
    await secondPool.end();

    expect(
      categories.map(({ name, position }) => ({ name, position })),
    ).toEqual([
      { name: "Later", position: 0 },
      { name: "Earlier", position: 1 },
    ]);
  });

  it("undoes a pending delete without losing subscription assignment", async () => {
    const ownerId = currentOwner();
    const feedId = await createFeed();
    const saved = await repository.create(ownerId, "Saved", "saved");
    await db
      .insert(subscription)
      .values({ ownerId, feedId, categoryId: saved.id });

    await repository.requestDelete(
      ownerId,
      saved.id,
      new Date(Date.now() + 60_000),
    );
    await repository.undoDelete(ownerId, saved.id);

    const [restored] = await db
      .select()
      .from(category)
      .where(eq(category.id, saved.id));
    const [assigned] = await db
      .select()
      .from(subscription)
      .where(
        and(eq(subscription.ownerId, ownerId), eq(subscription.feedId, feedId)),
      );
    expect(restored?.pendingDeleteAt).toBeNull();
    expect(assigned?.categoryId).toBe(saved.id);
  });

  it("keeps active positions dense when creating after a pending delete", async () => {
    const ownerId = currentOwner();
    await repository.create(ownerId, "Active", "active");
    await db.insert(category).values({
      ownerId,
      name: "Pending",
      normalizedName: "pending",
      position: 1,
      pendingDeleteAt: new Date(Date.now() + 60_000),
    });
    await db.insert(category).values({
      ownerId,
      name: "Pending later",
      normalizedName: "pending-later",
      position: 2,
      pendingDeleteAt: new Date(Date.now() + 120_000),
    });

    const saved = await repository.create(ownerId, "New", "new");

    expect(saved.position).toBe(1);

    const active = await db
      .select()
      .from(category)
      .where(eq(category.ownerId, ownerId))
      .orderBy(asc(category.position));
    expect(
      active
        .filter((item) => item.pendingDeleteAt === null)
        .map((item) => item.position),
    ).toEqual([0, 1]);
    expect(
      active
        .filter((item) => item.pendingDeleteAt !== null)
        .map((item) => item.position),
    ).toEqual([2, 3]);
  });

  it("finalizes expired categories, uncategorizes subscriptions, and compacts active positions", async () => {
    const ownerId = currentOwner();
    const feedId = await createFeed();
    const first = await repository.create(ownerId, "Expired", "expired");
    await repository.create(ownerId, "Kept", "kept");
    await db
      .insert(subscription)
      .values({ ownerId, feedId, categoryId: first.id });
    await repository.requestDelete(
      ownerId,
      first.id,
      new Date(Date.now() - 1_000),
    );

    const beforeFinalize = await db
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, ownerId));
    const result = await repository.finalizeExpired(10, new Date());
    const remaining = await db
      .select()
      .from(category)
      .where(eq(category.ownerId, ownerId))
      .orderBy(asc(category.position));
    const [assigned] = await db
      .select()
      .from(subscription)
      .where(
        and(eq(subscription.ownerId, ownerId), eq(subscription.feedId, feedId)),
      );

    expect(result).toMatchObject({ ownerCount: 1, categoryCount: 1 });
    expect(remaining.map((item) => item.position)).toEqual([0]);
    expect(assigned?.categoryId).toBeNull();
    const afterFinalize = await db
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, ownerId));
    expect(afterFinalize[0]?.revision).toBe(
      (beforeFinalize[0]?.revision ?? 0) + 1,
    );
    await expect(
      repository.finalizeExpired(10, new Date()),
    ).resolves.toMatchObject({
      ownerCount: 0,
      categoryCount: 0,
    });
    const afterRepeat = await db
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, ownerId));
    expect(afterRepeat[0]?.revision).toBe(afterFinalize[0]?.revision);
  });

  it("finalizes no more than the requested number of categories", async () => {
    const ownerId = currentOwner();
    const first = await repository.create(ownerId, "First", "first");
    const second = await repository.create(ownerId, "Second", "second");
    await repository.requestDelete(
      ownerId,
      first.id,
      new Date(Date.now() - 1_000),
    );
    await repository.requestDelete(
      ownerId,
      second.id,
      new Date(Date.now() - 1_000),
    );

    await expect(
      repository.finalizeExpired(1, new Date()),
    ).resolves.toMatchObject({
      categoryCount: 1,
    });
    expect(
      (
        await db.select().from(category).where(eq(category.ownerId, ownerId))
      ).filter((item) => item.pendingDeleteAt !== null),
    ).toHaveLength(1);
    await expect(
      repository.finalizeExpired(1, new Date()),
    ).resolves.toMatchObject({
      categoryCount: 1,
    });
  });

  it("does not allow another owner to rename or delete a category", async () => {
    const ownerId = currentOwner();
    const otherOwnerId = await createOwner();
    const saved = await repository.create(ownerId, "Private", "private");

    expect(
      await repository.rename(otherOwnerId, saved.id, "Changed", "changed"),
    ).toBeNull();
    expect(
      await repository.requestDelete(otherOwnerId, saved.id, new Date()),
    ).toBeNull();
    expect(
      (await db.select().from(category).where(eq(category.id, saved.id)))[0]
        ?.name,
    ).toBe("Private");
  });

  it("rolls back category and revision state when a duplicate create fails", async () => {
    const ownerId = currentOwner();
    const feedId = await createFeed();
    await repository.create(ownerId, "Existing", "existing");
    const existing = (
      await db.select().from(category).where(eq(category.ownerId, ownerId))
    )[0];
    if (!existing) throw new Error("Expected existing category");
    await db.insert(subscription).values({
      ownerId,
      feedId,
      categoryId: existing.id,
    });
    const before = await db
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, ownerId));

    await expect(
      repository.create(ownerId, "Duplicate", "existing"),
    ).rejects.toThrow();

    const afterCategories = await db
      .select()
      .from(category)
      .where(eq(category.ownerId, ownerId));
    const afterPreference = await db
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, ownerId));
    expect(afterCategories).toHaveLength(1);
    expect(afterPreference[0]?.revision).toBe(before[0]?.revision);
    const [unchangedSubscription] = await db
      .select()
      .from(subscription)
      .where(
        and(eq(subscription.ownerId, ownerId), eq(subscription.feedId, feedId)),
      );
    expect(unchangedSubscription?.categoryId).toBe(existing.id);
  });
});

afterAll(async () => {
  for (const ownerId of owners)
    await db.delete(user).where(eq(user.id, ownerId));
  for (const feedId of feeds) await db.delete(feed).where(eq(feed.id, feedId));
  await pool.end();
});
