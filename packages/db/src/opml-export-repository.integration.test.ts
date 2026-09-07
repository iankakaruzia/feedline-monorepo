import { randomUUID } from "node:crypto";

import { env } from "@feedline-monorepo/env/server";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createFeedRepository } from "./feed-repository";
import * as schema from "./schema";
import { category, feed, subscription, user, userPreference } from "./schema";

const pool = new Pool({ connectionString: env.DATABASE_URL });
const db = drizzle(pool, { schema });
const repository = createFeedRepository(db);
const owners: string[] = [];

// feed.canonical_url is globally unique and feed rows outlive their owners,
// so every run needs its own URL space.
const run = randomUUID();

function feedUrl(name: string) {
  return `https://${name}.example/${run}/feed.xml`;
}

async function createOwner() {
  const ownerId = `opml-export-${randomUUID()}`;
  owners.push(ownerId);
  await db.insert(user).values({
    id: ownerId,
    name: ownerId,
    email: `${ownerId}@example.test`,
    emailVerified: true,
  });
  await db.insert(userPreference).values({ ownerId });
  return ownerId;
}

async function createCategory(ownerId: string, name: string, position: number) {
  const id = randomUUID();
  await db.insert(category).values({
    id,
    ownerId,
    name,
    normalizedName: `${name.toLowerCase()}-${position}`,
    position,
  });
  return id;
}

async function subscribeTo(
  ownerId: string,
  values: {
    name: string;
    title?: string;
    description?: string | null;
    siteUrl?: string | null;
    categoryId?: string | null;
    customTitle?: string | null;
  },
) {
  const feedId = randomUUID();
  await db.insert(feed).values({
    id: feedId,
    canonicalUrl: feedUrl(values.name),
    title: values.title ?? values.name,
    description: values.description ?? null,
    siteUrl: values.siteUrl ?? null,
    health: "error",
    failureCount: 7,
  });
  await db.insert(subscription).values({
    ownerId,
    feedId,
    categoryId: values.categoryId ?? null,
    customTitle: values.customTitle ?? null,
  });
  return feedId;
}

afterAll(async () => {
  for (const ownerId of owners) {
    await db.delete(user).where(eq(user.id, ownerId));
  }
  await db.$client.end();
});

describe("listSubscriptionsForExport", () => {
  let ownerId: string;

  beforeEach(async () => {
    ownerId = await createOwner();
  });

  it("returns nothing for an owner with no subscriptions", async () => {
    await expect(
      repository.listSubscriptionsForExport(ownerId),
    ).resolves.toEqual([]);
  });

  it("carries the feed's public metadata and its category name", async () => {
    const categoryId = await createCategory(ownerId, "Frontend", 0);
    await subscribeTo(ownerId, {
      name: "css-tricks",
      title: "CSS-Tricks",
      description: "Tips and tricks.",
      siteUrl: "https://css-tricks.example/",
      categoryId,
    });

    await expect(
      repository.listSubscriptionsForExport(ownerId),
    ).resolves.toEqual([
      {
        title: "CSS-Tricks",
        customTitle: null,
        canonicalUrl: feedUrl("css-tricks"),
        siteUrl: "https://css-tricks.example/",
        description: "Tips and tricks.",
        categoryName: "Frontend",
        categoryPosition: 0,
      },
    ]);
  });

  it("selects no health, failure, or read-state column", async () => {
    await subscribeTo(ownerId, { name: "solo" });

    const [row] = await repository.listSubscriptionsForExport(ownerId);

    expect(Object.keys(row ?? {}).sort()).toEqual([
      "canonicalUrl",
      "categoryName",
      "categoryPosition",
      "customTitle",
      "description",
      "siteUrl",
      "title",
    ]);
  });

  it("orders by category position and puts uncategorized feeds last", async () => {
    const second = await createCategory(ownerId, "Design", 1);
    const first = await createCategory(ownerId, "Frontend", 0);
    await subscribeTo(ownerId, { name: "loose", categoryId: null });
    await subscribeTo(ownerId, { name: "design-one", categoryId: second });
    await subscribeTo(ownerId, { name: "frontend-one", categoryId: first });

    const rows = await repository.listSubscriptionsForExport(ownerId);

    expect(rows.map((row) => row.categoryName)).toEqual([
      "Frontend",
      "Design",
      null,
    ]);
  });

  it("treats a category awaiting deletion as no category", async () => {
    const categoryId = await createCategory(ownerId, "Doomed", 0);
    await db
      .update(category)
      .set({ pendingDeleteAt: new Date() })
      .where(eq(category.id, categoryId));
    await subscribeTo(ownerId, { name: "orphan-soon", categoryId });

    const rows = await repository.listSubscriptionsForExport(ownerId);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.categoryName).toBeNull();
  });

  it("never returns another owner's subscriptions", async () => {
    const otherOwner = await createOwner();
    await subscribeTo(otherOwner, { name: "theirs" });
    await subscribeTo(ownerId, { name: "mine" });

    const rows = await repository.listSubscriptionsForExport(ownerId);

    expect(rows.map((row) => row.canonicalUrl)).toEqual([feedUrl("mine")]);
  });
});
