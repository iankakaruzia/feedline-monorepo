import { randomUUID } from "node:crypto";

import { env } from "@feedline-monorepo/env/server";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createCategoryRepository } from "./category-repository";
import { createFeedRepository } from "./feed-repository";
import * as schema from "./schema";
import { category, feed, subscription, user, userPreference } from "./schema";

const pool = new Pool({ connectionString: env.DATABASE_URL });
const db = drizzle(pool, { schema });
const repository = createFeedRepository(db);
const categories = createCategoryRepository(db);
const owners: string[] = [];

// feed.canonical_url is globally unique and feed rows outlive their owners,
// so every run needs its own URL space.
const run = randomUUID();

function feedUrl(name: string) {
  return `https://${name}.example/${run}/feed.xml`;
}

async function createOwner() {
  const ownerId = `opml-import-${randomUUID()}`;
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

async function subscribeTo(ownerId: string, canonicalUrl: string) {
  const feedId = randomUUID();
  await db.insert(feed).values({ id: feedId, canonicalUrl, title: "Seeded" });
  await db.insert(subscription).values({ ownerId, feedId });
  return feedId;
}

function currentOwner() {
  const ownerId = owners.at(-1);
  if (!ownerId) throw new Error("Expected an integration test owner");
  return ownerId;
}

afterAll(async () => {
  for (const ownerId of owners) {
    await db.delete(user).where(eq(user.id, ownerId));
  }
  await db.$client.end();
});

describe("findSubscribedCanonicalUrls", () => {
  beforeEach(async () => {
    await createOwner();
  });

  it("returns only the queried URLs this owner already subscribes to", async () => {
    const ownerId = currentOwner();
    await subscribeTo(ownerId, feedUrl("known"));
    await subscribeTo(ownerId, feedUrl("other"));

    await expect(
      repository.findSubscribedCanonicalUrls({
        ownerId,
        canonicalUrls: [feedUrl("known"), feedUrl("unknown")],
      }),
    ).resolves.toEqual([feedUrl("known")]);
  });

  it("does not report another owner's subscription", async () => {
    const stranger = await createOwner();
    await subscribeTo(stranger, feedUrl("stranger"));
    const ownerId = owners.at(-2);
    if (!ownerId) throw new Error("Expected two integration test owners");

    await expect(
      repository.findSubscribedCanonicalUrls({
        ownerId,
        canonicalUrls: [feedUrl("stranger")],
      }),
    ).resolves.toEqual([]);
  });

  it("answers an empty query without touching the database", async () => {
    await expect(
      repository.findSubscribedCanonicalUrls({
        ownerId: currentOwner(),
        canonicalUrls: [],
      }),
    ).resolves.toEqual([]);
  });
});

describe("resolveCategoriesByName", () => {
  beforeEach(async () => {
    await createOwner();
  });

  it("creates missing categories, reuses existing ones, and bumps the revision", async () => {
    const ownerId = currentOwner();
    await db.insert(category).values({
      ownerId,
      name: "Design",
      normalizedName: "design",
      position: 0,
    });

    const first = await categories.resolveCategoriesByName({
      ownerId,
      names: ["Design", "Frontend"],
    });

    expect(Object.keys(first.categoryIdsByName).sort()).toEqual([
      "design",
      "frontend",
    ]);

    const rows = await db
      .select({ name: category.name, position: category.position })
      .from(category)
      .where(eq(category.ownerId, ownerId))
      .orderBy(asc(category.position));
    expect(rows).toEqual([
      { name: "Design", position: 0 },
      { name: "Frontend", position: 1 },
    ]);

    const [preference] = await db
      .select({ revision: userPreference.revision })
      .from(userPreference)
      .where(eq(userPreference.ownerId, ownerId));
    expect(preference?.revision).toBe(1);

    // A second call for the same names is a no-op: same ids, no new revision.
    const second = await categories.resolveCategoriesByName({
      ownerId,
      names: ["Design", "Frontend"],
    });
    expect(second.categoryIdsByName).toEqual(first.categoryIdsByName);

    const [unchanged] = await db
      .select({ revision: userPreference.revision })
      .from(userPreference)
      .where(eq(userPreference.ownerId, ownerId));
    expect(unchanged?.revision).toBe(1);
  });

  it("restores a category awaiting deletion rather than filing feeds into it", async () => {
    const ownerId = currentOwner();
    const [pending] = await db
      .insert(category)
      .values({
        ownerId,
        name: "Design",
        normalizedName: "design",
        position: 0,
        pendingDeleteAt: new Date(Date.now() + 60_000),
      })
      .returning({ id: category.id });

    const resolved = await categories.resolveCategoriesByName({
      ownerId,
      names: ["Design"],
    });

    // The owner/name unique index does not exempt a pending row, so the name
    // cannot be recreated alongside it. Returning its id unchanged would file
    // the imported feeds into a category finalizeExpired is about to delete,
    // silently emptying them again.
    expect(resolved.categoryIdsByName.design).toBe(pending?.id);

    const [row] = await db
      .select({
        pendingDeleteAt: category.pendingDeleteAt,
        position: category.position,
      })
      .from(category)
      .where(eq(category.ownerId, ownerId));
    expect(row?.pendingDeleteAt).toBeNull();
    expect(row?.position).toBe(0);
  });

  it("matches an existing category whose name differs only by case", async () => {
    const ownerId = currentOwner();
    await db.insert(category).values({
      ownerId,
      name: "Backend & DevOps",
      normalizedName: "backend & devops",
      position: 0,
    });

    const resolved = await categories.resolveCategoriesByName({
      ownerId,
      names: ["BACKEND & DEVOPS"],
    });

    const rows = await db
      .select({ id: category.id })
      .from(category)
      .where(eq(category.ownerId, ownerId));
    expect(rows).toHaveLength(1);
    expect(resolved.categoryIdsByName["backend & devops"]).toBe(rows[0]?.id);
  });
});
