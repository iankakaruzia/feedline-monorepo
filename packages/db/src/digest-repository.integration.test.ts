import { randomUUID } from "node:crypto";

import { inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { createDb } from ".";
import { createDigestRepository } from "./digest-repository";
import {
  bookmark,
  category,
  feed,
  feedItem,
  itemReadState,
  subscription,
  user,
} from "./schema";

const db = createDb();
const repository = createDigestRepository(db);

const now = new Date("2026-09-08T18:00:00.000Z");
const since = new Date("2026-09-08T06:00:00.000Z");
const beforeWindow = new Date("2026-09-08T05:00:00.000Z");

const created: { owners: string[]; feeds: string[] } = {
  owners: [],
  feeds: [],
};

function minutesBefore(minutes: number) {
  return new Date(now.getTime() - minutes * 60 * 1000);
}

async function createOwner() {
  const ownerId = `per50-digest-${randomUUID()}`;
  created.owners.push(ownerId);
  await db.insert(user).values({
    id: ownerId,
    name: "PER-50 reader",
    email: `${ownerId}@example.test`,
    emailVerified: true,
  });
  return ownerId;
}

async function createCategory(ownerId: string, name: string, position: number) {
  const [row] = await db
    .insert(category)
    .values({
      ownerId,
      name,
      normalizedName: name.toLowerCase(),
      position,
    })
    .returning({ id: category.id });
  if (!row) throw new Error("Expected a category");
  return row.id;
}

async function createFeed(title: string) {
  const feedId = randomUUID();
  created.feeds.push(feedId);
  await db.insert(feed).values({
    id: feedId,
    canonicalUrl: `https://example.test/${feedId}.xml`,
    title,
  });
  return feedId;
}

async function subscribe(
  ownerId: string,
  feedId: string,
  categoryId: string | null,
) {
  await db.insert(subscription).values({ ownerId, feedId, categoryId });
}

async function addItem(
  feedId: string,
  overrides: Partial<typeof feedItem.$inferInsert> = {},
) {
  const [row] = await db
    .insert(feedItem)
    .values({
      feedId,
      identityKind: "guid",
      identityValue: randomUUID(),
      title: "An article",
      publishedAt: minutesBefore(30),
      receivedAt: minutesBefore(30),
      ...overrides,
    })
    .returning({ id: feedItem.id });
  if (!row) throw new Error("Expected an item");
  return row.id;
}

afterEach(async () => {
  if (created.owners.length > 0) {
    await db.delete(user).where(inArray(user.id, created.owners));
  }
  if (created.feeds.length > 0) {
    await db.delete(feed).where(inArray(feed.id, created.feeds));
  }
  created.owners.length = 0;
  created.feeds.length = 0;
});

describe("digest candidates", () => {
  it("returns only what arrived inside the window", async () => {
    const ownerId = await createOwner();
    const feedId = await createFeed("Frontend Weekly");
    await subscribe(ownerId, feedId, null);
    const inside = await addItem(feedId);
    await addItem(feedId, {
      publishedAt: beforeWindow,
      receivedAt: beforeWindow,
    });

    const { candidates, totals } = await repository.listDigestCandidates({
      ownerId,
      since,
      perSourceCap: 2,
    });

    expect(candidates.map((row) => row.id)).toEqual([inside]);
    expect(totals).toEqual([
      { categoryId: null, name: null, position: null, newItemCount: 1 },
    ]);
  });

  // A feed that publishes back-dated articles still counts as an arrival: the
  // window asks what reached the reader, not when someone wrote it.
  it("measures arrival, not publication", async () => {
    const ownerId = await createOwner();
    const feedId = await createFeed("Slow Blog");
    await subscribe(ownerId, feedId, null);
    const backdated = await addItem(feedId, {
      publishedAt: new Date("2026-08-01T00:00:00.000Z"),
      receivedAt: minutesBefore(10),
    });

    const { candidates } = await repository.listDigestCandidates({
      ownerId,
      since,
      perSourceCap: 2,
    });

    expect(candidates.map((row) => row.id)).toEqual([backdated]);
  });

  it("takes only the newest two from any one source", async () => {
    const ownerId = await createOwner();
    const feedId = await createFeed("Prolific");
    await subscribe(ownerId, feedId, null);
    const newest = await addItem(feedId, { publishedAt: minutesBefore(5) });
    const second = await addItem(feedId, { publishedAt: minutesBefore(10) });
    await addItem(feedId, { publishedAt: minutesBefore(15) });
    await addItem(feedId, { publishedAt: minutesBefore(20) });

    const { candidates, totals } = await repository.listDigestCandidates({
      ownerId,
      since,
      perSourceCap: 2,
    });

    expect(new Set(candidates.map((row) => row.id))).toEqual(
      new Set([newest, second]),
    );
    expect(totals[0]?.newItemCount).toBe(4);
  });

  it("ranks an article with no publication date by when it arrived", async () => {
    const ownerId = await createOwner();
    const feedId = await createFeed("Undated");
    await subscribe(ownerId, feedId, null);
    const undated = await addItem(feedId, {
      publishedAt: null,
      receivedAt: minutesBefore(1),
    });
    const dated = await addItem(feedId, {
      publishedAt: minutesBefore(120),
      receivedAt: minutesBefore(120),
    });
    await addItem(feedId, {
      publishedAt: minutesBefore(240),
      receivedAt: minutesBefore(240),
    });

    const { candidates } = await repository.listDigestCandidates({
      ownerId,
      since,
      perSourceCap: 2,
    });

    expect(new Set(candidates.map((row) => row.id))).toEqual(
      new Set([undated, dated]),
    );
  });

  it("counts each category separately and orders them by position", async () => {
    const ownerId = await createOwner();
    const design = await createCategory(ownerId, "Design", 0);
    const devops = await createCategory(ownerId, "DevOps", 1);
    const designFeed = await createFeed("Design Desk");
    const devopsFeed = await createFeed("Ops Weekly");
    const looseFeed = await createFeed("Loose Ends");
    await subscribe(ownerId, designFeed, design);
    await subscribe(ownerId, devopsFeed, devops);
    await subscribe(ownerId, looseFeed, null);
    await addItem(designFeed);
    await addItem(devopsFeed);
    await addItem(devopsFeed, { publishedAt: minutesBefore(40) });
    await addItem(looseFeed);

    const { totals } = await repository.listDigestCandidates({
      ownerId,
      since,
      perSourceCap: 2,
    });

    expect(totals).toEqual([
      { categoryId: design, name: "Design", position: 0, newItemCount: 1 },
      { categoryId: devops, name: "DevOps", position: 1, newItemCount: 2 },
      { categoryId: null, name: null, position: null, newItemCount: 1 },
    ]);
  });

  it("carries the reader's own read and saved state", async () => {
    const ownerId = await createOwner();
    const feedId = await createFeed("Frontend Weekly");
    await subscribe(ownerId, feedId, null);
    const itemId = await addItem(feedId);
    await db
      .insert(itemReadState)
      .values({ ownerId, itemId, isRead: true, readAt: now });
    await db.insert(bookmark).values({ ownerId, itemId });

    const { candidates } = await repository.listDigestCandidates({
      ownerId,
      since,
      perSourceCap: 2,
    });

    expect(candidates[0]).toMatchObject({
      id: itemId,
      isRead: true,
      isBookmarked: true,
      sourceTitle: "Frontend Weekly",
    });
  });

  it("prefers the reader's own title for a shared feed", async () => {
    const ownerId = await createOwner();
    const feedId = await createFeed("Frontend Weekly");
    await db
      .insert(subscription)
      .values({ ownerId, feedId, customTitle: "My Frontend" });
    await addItem(feedId);

    const { candidates } = await repository.listDigestCandidates({
      ownerId,
      since,
      perSourceCap: 2,
    });

    expect(candidates[0]?.sourceTitle).toBe("My Frontend");
  });

  it("shows one reader nothing of another's subscriptions", async () => {
    const reader = await createOwner();
    const other = await createOwner();
    const feedId = await createFeed("Frontend Weekly");
    await subscribe(other, feedId, null);
    await addItem(feedId);

    const { candidates, totals } = await repository.listDigestCandidates({
      ownerId: reader,
      since,
      perSourceCap: 2,
    });

    expect(candidates).toEqual([]);
    expect(totals).toEqual([]);
    await expect(repository.countSubscriptions(reader)).resolves.toBe(0);
    await expect(repository.countSubscriptions(other)).resolves.toBe(1);
  });
});
