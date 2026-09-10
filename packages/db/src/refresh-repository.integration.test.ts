import { randomUUID } from "node:crypto";

import { eq, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { createDb } from ".";
import { createRefreshRepository } from "./refresh-repository";
import {
  category,
  feed,
  feedItem,
  subscription,
  user,
  userPreference,
} from "./schema";

const db = createDb();
const repository = createRefreshRepository(db);

const now = new Date("2026-09-07T12:00:00.000Z");
const lastCheckedAt = new Date("2026-09-07T11:50:00.000Z");

const created: { owners: string[]; feeds: string[] } = {
  owners: [],
  feeds: [],
};

async function createOwner(refreshInterval?: number) {
  const ownerId = `per49-${randomUUID()}`;
  created.owners.push(ownerId);
  await db.insert(user).values({
    id: ownerId,
    name: "PER-49 reader",
    email: `${ownerId}@example.test`,
    emailVerified: true,
  });
  if (refreshInterval !== undefined) {
    await db.insert(userPreference).values({ ownerId, refreshInterval });
  }
  return ownerId;
}

async function createFeed(overrides: Partial<typeof feed.$inferInsert> = {}) {
  const feedId = randomUUID();
  created.feeds.push(feedId);
  await db.insert(feed).values({
    id: feedId,
    canonicalUrl: `https://example.test/${feedId}.xml`,
    title: "PER-49 feed",
    lastCheckedAt,
    nextFetchAt: new Date("2026-09-07T12:20:00.000Z"),
    ...overrides,
  });
  return feedId;
}

async function subscribe(ownerId: string, feedId: string, categoryId?: string) {
  const [row] = await db
    .insert(subscription)
    .values({ ownerId, feedId, categoryId: categoryId ?? null })
    .returning({ id: subscription.id });
  if (!row) throw new Error("Expected a subscription");
  return row.id;
}

async function readFeed(feedId: string) {
  const [row] = await db.select().from(feed).where(eq(feed.id, feedId));
  if (!row) throw new Error("Expected a feed");
  return row;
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

describe("refresh demand", () => {
  it.each([
    [900, 900],
    [1800, 1800],
    [3600, 3600],
  ])("reads the reader's own %i second interval", async (stored, expected) => {
    const ownerId = await createOwner(stored);
    const feedId = await createFeed();
    await subscribe(ownerId, feedId);

    await expect(repository.getRefreshDemand(feedId)).resolves.toBe(expected);
  });

  it("asks for nothing when the only subscriber chose manual only", async () => {
    const ownerId = await createOwner(0);
    const feedId = await createFeed();
    await subscribe(ownerId, feedId);

    await expect(repository.getRefreshDemand(feedId)).resolves.toBeNull();
  });

  // The preference row is created lazily, so a reader who has never opened
  // settings must still count as wanting the default cadence.
  it("treats a reader with no preference row as the default", async () => {
    const ownerId = await createOwner();
    const feedId = await createFeed();
    await subscribe(ownerId, feedId);

    await expect(repository.getRefreshDemand(feedId)).resolves.toBe(1800);
  });

  it("takes the shortest automatic interval among a shared feed's readers", async () => {
    const feedId = await createFeed();
    await subscribe(await createOwner(3600), feedId);
    await subscribe(await createOwner(900), feedId);
    await subscribe(await createOwner(0), feedId);

    await expect(repository.getRefreshDemand(feedId)).resolves.toBe(900);
  });
});

describe("rescheduling after an interval change", () => {
  it("moves the due time onto the new cadence", async () => {
    const ownerId = await createOwner(900);
    const feedId = await createFeed();
    await subscribe(ownerId, feedId);

    await repository.rescheduleOwnerFeeds({ ownerId, now });

    // 11:50 last checked + 15 minutes, which is still ahead of 12:00.
    expect((await readFeed(feedId)).nextFetchAt).toEqual(
      new Date("2026-09-07T12:05:00.000Z"),
    );
  });

  it("never schedules a feed in the past", async () => {
    const ownerId = await createOwner(900);
    const feedId = await createFeed({
      lastCheckedAt: new Date("2026-09-07T08:00:00.000Z"),
    });
    await subscribe(ownerId, feedId);

    await repository.rescheduleOwnerFeeds({ ownerId, now });

    expect((await readFeed(feedId)).nextFetchAt).toEqual(now);
  });

  it("stops scheduling a feed when the reader switches to manual only", async () => {
    const ownerId = await createOwner(0);
    const feedId = await createFeed();
    await subscribe(ownerId, feedId);

    await repository.rescheduleOwnerFeeds({ ownerId, now });

    expect((await readFeed(feedId)).nextFetchAt).toBeNull();
  });

  it("keeps a feed another reader still wants on the shorter cadence", async () => {
    const feedId = await createFeed();
    const quiet = await createOwner(0);
    await subscribe(quiet, feedId);
    await subscribe(await createOwner(900), feedId);

    await repository.rescheduleOwnerFeeds({ ownerId: quiet, now });

    expect((await readFeed(feedId)).nextFetchAt).toEqual(
      new Date("2026-09-07T12:05:00.000Z"),
    );
  });

  // Choosing "every 15 minutes" is not a request to hit a failing server four
  // times an hour; the failure path owns retry_at.
  it("leaves a feed in a retry backoff alone", async () => {
    const ownerId = await createOwner(900);
    const retryAt = new Date("2026-09-08T00:00:00.000Z");
    const feedId = await createFeed({ nextFetchAt: null, retryAt });
    await subscribe(ownerId, feedId);

    await repository.rescheduleOwnerFeeds({ ownerId, now });

    const row = await readFeed(feedId);
    expect(row.nextFetchAt).toBeNull();
    expect(row.retryAt).toEqual(retryAt);
  });

  it("does not touch feeds the reader does not follow", async () => {
    const ownerId = await createOwner(900);
    const strangerFeed = await createFeed();
    await subscribe(await createOwner(3600), strangerFeed);

    await repository.rescheduleOwnerFeeds({ ownerId, now });

    expect((await readFeed(strangerFeed)).nextFetchAt).toEqual(
      new Date("2026-09-07T12:20:00.000Z"),
    );
  });
});

describe("marking feeds due", () => {
  it("brings a scheduled feed forward and reports the subscription", async () => {
    const ownerId = await createOwner(3600);
    const feedId = await createFeed();
    const subscriptionId = await subscribe(ownerId, feedId);

    await expect(
      repository.markFeedsDue({ ownerId, feedIds: [feedId], now }),
    ).resolves.toEqual([{ subscriptionId, feedId }]);
    expect((await readFeed(feedId)).nextFetchAt).toEqual(now);
  });

  // Recovering a dead feed is the point of pressing refresh on it.
  it("overrides a permanent-failure backoff", async () => {
    const ownerId = await createOwner(3600);
    const feedId = await createFeed({
      nextFetchAt: new Date("2026-09-08T12:00:00.000Z"),
      retryAt: new Date("2026-09-08T12:00:00.000Z"),
      health: "error",
      failureCount: 5,
    });
    await subscribe(ownerId, feedId);

    await repository.markFeedsDue({ ownerId, feedIds: [feedId], now });

    const row = await readFeed(feedId);
    expect(row.nextFetchAt).toEqual(now);
    expect(row.retryAt).toBeNull();
    // Health is the job's to clear, not the request's.
    expect(row.health).toBe("error");
    expect(row.failureCount).toBe(5);
  });

  it("leaves a feed another run is already fetching untouched", async () => {
    const ownerId = await createOwner(3600);
    const leaseExpiresAt = new Date("2026-09-07T12:00:30.000Z");
    const scheduled = new Date("2026-09-07T12:20:00.000Z");
    const feedId = await createFeed({
      leaseToken: randomUUID(),
      leaseExpiresAt,
    });
    await subscribe(ownerId, feedId);

    await repository.markFeedsDue({ ownerId, feedIds: [feedId], now });

    expect((await readFeed(feedId)).nextFetchAt).toEqual(scheduled);
  });

  it("ignores a feed the reader does not follow", async () => {
    const ownerId = await createOwner(3600);
    const strangerFeed = await createFeed();
    await subscribe(await createOwner(3600), strangerFeed);

    await expect(
      repository.markFeedsDue({ ownerId, feedIds: [strangerFeed], now }),
    ).resolves.toEqual([]);
    expect((await readFeed(strangerFeed)).nextFetchAt).toEqual(
      new Date("2026-09-07T12:20:00.000Z"),
    );
  });
});

describe("refresh status", () => {
  async function addItem(feedId: string, receivedAt: Date) {
    await db.insert(feedItem).values({
      feedId,
      identityKind: "guid",
      identityValue: randomUUID(),
      title: "PER-49 item",
      receivedAt,
    });
  }

  it("reports the newest successful fetch across the scope", async () => {
    const ownerId = await createOwner(1800);
    const older = await createFeed({
      lastSuccessfulFetchAt: new Date("2026-09-07T10:00:00.000Z"),
    });
    const newer = await createFeed({
      lastSuccessfulFetchAt: new Date("2026-09-07T11:30:00.000Z"),
    });
    await subscribe(ownerId, older);
    await subscribe(ownerId, newer);

    const status = await repository.refreshStatus({ ownerId });

    expect(status.lastUpdatedAt).toEqual(new Date("2026-09-07T11:30:00.000Z"));
    expect(status.feedIds).toHaveLength(2);
  });

  it("reports no last update when nothing has ever been fetched", async () => {
    const ownerId = await createOwner(1800);
    await subscribe(ownerId, await createFeed());

    await expect(repository.refreshStatus({ ownerId })).resolves.toMatchObject({
      lastUpdatedAt: null,
      newItemCount: 0,
    });
  });

  // Arrivals are compared against feed_item.received_at, a server clock, so the
  // marker the reader echoes back has to come from the same clock. A browser
  // running slow would otherwise count the same articles forever.
  it("issues the marker itself rather than trusting the caller's clock", async () => {
    const ownerId = await createOwner(1800);
    await subscribe(ownerId, await createFeed());
    const before = new Date();

    const status = await repository.refreshStatus({ ownerId });

    expect(status.asOf.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(status.asOf.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("counts nothing until the reader has a marker", async () => {
    const ownerId = await createOwner(1800);
    const feedId = await createFeed();
    await subscribe(ownerId, feedId);
    await addItem(feedId, new Date("2026-09-07T12:30:00.000Z"));

    await expect(repository.refreshStatus({ ownerId })).resolves.toMatchObject({
      newItemCount: 0,
    });
  });

  it("counts only what arrived after the marker", async () => {
    const ownerId = await createOwner(1800);
    const feedId = await createFeed();
    await subscribe(ownerId, feedId);
    await addItem(feedId, new Date("2026-09-07T11:00:00.000Z"));
    await addItem(feedId, new Date("2026-09-07T12:30:00.000Z"));
    await addItem(feedId, new Date("2026-09-07T12:45:00.000Z"));

    await expect(
      repository.refreshStatus({ ownerId, since: now }),
    ).resolves.toMatchObject({ newItemCount: 2 });
  });

  it("narrows to one category, feeds and arrivals alike", async () => {
    const ownerId = await createOwner(1800);
    const [categoryRow] = await db
      .insert(category)
      .values({
        ownerId,
        name: "Frontend",
        normalizedName: "frontend",
        position: 0,
      })
      .returning({ id: category.id });
    if (!categoryRow) throw new Error("Expected a category");
    const inside = await createFeed();
    const outside = await createFeed();
    await subscribe(ownerId, inside, categoryRow.id);
    await subscribe(ownerId, outside);
    await addItem(inside, new Date("2026-09-07T12:30:00.000Z"));
    await addItem(outside, new Date("2026-09-07T12:30:00.000Z"));

    const status = await repository.refreshStatus({
      ownerId,
      scope: { categoryId: categoryRow.id },
      since: now,
    });

    expect(status.feedIds).toEqual([inside]);
    expect(status.newItemCount).toBe(1);
  });

  it("narrows to the uncategorized destination the same way", async () => {
    const ownerId = await createOwner(1800);
    const [categoryRow] = await db
      .insert(category)
      .values({
        ownerId,
        name: "Frontend",
        normalizedName: "frontend",
        position: 0,
      })
      .returning({ id: category.id });
    if (!categoryRow) throw new Error("Expected a category");
    const filed = await createFeed();
    const unfiled = await createFeed();
    await subscribe(ownerId, filed, categoryRow.id);
    await subscribe(ownerId, unfiled);
    await addItem(filed, new Date("2026-09-07T12:30:00.000Z"));
    await addItem(unfiled, new Date("2026-09-07T12:30:00.000Z"));

    const status = await repository.refreshStatus({
      ownerId,
      scope: { uncategorized: true },
      since: now,
    });

    expect(status.feedIds).toEqual([unfiled]);
    expect(status.newItemCount).toBe(1);
  });

  it("never counts a feed the reader does not follow", async () => {
    const ownerId = await createOwner(1800);
    const strangerFeed = await createFeed();
    await subscribe(await createOwner(1800), strangerFeed);
    await addItem(strangerFeed, new Date("2026-09-07T12:30:00.000Z"));

    await expect(
      repository.refreshStatus({ ownerId, since: now }),
    ).resolves.toMatchObject({
      feedIds: [],
      lastUpdatedAt: null,
      newItemCount: 0,
    });
  });
});
