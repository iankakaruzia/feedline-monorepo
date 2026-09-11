import { randomUUID } from "node:crypto";

import { inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { createDb } from ".";
import { createFeedRepository } from "./feed-repository";
import { createRefreshRepository } from "./refresh-repository";
import { feed, feedFetchAttempt, subscription, user } from "./schema";

const db = createDb();
const feeds = createFeedRepository(db);
const refresh = createRefreshRepository(db);

const DAY_MS = 24 * 60 * 60 * 1000;

const created: { owners: string[]; feeds: string[] } = {
  owners: [],
  feeds: [],
};

async function createOwner() {
  const ownerId = `per59-${randomUUID()}`;
  created.owners.push(ownerId);
  await db.insert(user).values({
    id: ownerId,
    name: "PER-59 reader",
    email: `${ownerId}@example.test`,
    emailVerified: true,
  });
  return ownerId;
}

async function followFeed(
  ownerId: string,
  overrides: Partial<typeof feed.$inferInsert> = {},
) {
  const feedId = randomUUID();
  created.feeds.push(feedId);
  await db.insert(feed).values({
    id: feedId,
    canonicalUrl: `https://example.test/${feedId}.xml`,
    title: "PER-59 feed",
    lastSuccessfulFetchAt: new Date(Date.now() - DAY_MS),
    ...overrides,
  });
  await db.insert(subscription).values({ ownerId, feedId });
  return feedId;
}

async function recordFailure(
  feedId: string,
  startedAt: Date,
  errorCategory: string,
  httpStatus: number | null = null,
) {
  await db.insert(feedFetchAttempt).values({
    feedId,
    startedAt,
    finishedAt: startedAt,
    outcome: "retryable_error",
    httpStatus,
    errorCategory,
  });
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

describe("subscription health", () => {
  // A busy gateway never touches `health`, so the attempt that explains an
  // error is the last real failure, not whatever was recorded after it.
  it("names the failure that set the error, not a busy moment after it", async () => {
    const ownerId = await createOwner();
    const feedId = await followFeed(ownerId, { health: "error" });
    await recordFailure(feedId, new Date(Date.now() - 60_000), "timeout");
    await recordFailure(feedId, new Date(), "rate_limited");

    const [row] = await feeds.listSubscriptions(ownerId);

    expect(row).toMatchObject({ health: "error", errorCategory: "timeout" });
  });

  it("carries the failing status, the last check and the next retry", async () => {
    const ownerId = await createOwner();
    const lastCheckedAt = new Date("2026-09-10T11:00:00.000Z");
    const retryAt = new Date("2026-09-10T11:20:00.000Z");
    const feedId = await followFeed(ownerId, {
      health: "error",
      lastCheckedAt,
      retryAt,
    });
    await recordFailure(feedId, lastCheckedAt, "http_status", 429);

    const [row] = await feeds.listSubscriptions(ownerId);

    expect(row).toMatchObject({
      errorCategory: "http_status",
      httpStatus: 429,
      lastCheckedAt,
      nextRetryAt: retryAt,
    });
  });
});

describe("adding a feed that was failing", () => {
  const parsedFeed = {
    format: "rss2" as const,
    title: "PER-59 feed",
    description: null,
    siteUrl: null,
    iconUrl: null,
    entries: [],
    diagnostics: [],
  };

  // Adding a feed fetched it just now, so a shared row still carrying an
  // older failure would show the new reader an error for a feed that works.
  it("clears the failure the fetch it was added with disproves", async () => {
    const ownerId = await createOwner();
    const feedId = await followFeed(await createOwner(), {
      health: "error",
      failureCount: 3,
      retryAt: new Date(Date.now() + DAY_MS),
      likelyPermanentFailureAt: new Date(),
    });
    const [existing] = await db
      .select({ canonicalUrl: feed.canonicalUrl })
      .from(feed)
      .where(inArray(feed.id, [feedId]));

    await feeds.upsertFeed({
      ownerId,
      sourceUrl: existing?.canonicalUrl ?? "",
      parsedFeed,
      fetchedAt: new Date(),
    });

    const [row] = await feeds.listSubscriptions(ownerId);
    expect(row).toMatchObject({
      feedId,
      health: "active",
      failureCount: 0,
      likelyPermanentFailureAt: null,
      nextRetryAt: null,
    });
  });

  // The refresh job owns what a refresh learned, behind its lease; storing
  // its articles is not the moment to decide the feed is healthy.
  it("leaves failure state to the refresh job when it stores articles", async () => {
    const ownerId = await createOwner();
    const feedId = await followFeed(ownerId, {
      health: "error",
      failureCount: 2,
    });
    const [existing] = await db
      .select({ canonicalUrl: feed.canonicalUrl })
      .from(feed)
      .where(inArray(feed.id, [feedId]));

    await feeds.upsertFeed({
      ownerId,
      sourceUrl: existing?.canonicalUrl ?? "",
      parsedFeed,
    });

    const [row] = await feeds.listSubscriptions(ownerId);
    expect(row).toMatchObject({ health: "error", failureCount: 2 });
  });
});

describe("health summary", () => {
  it("counts every state, including the ones at zero", async () => {
    const ownerId = await createOwner();
    await followFeed(ownerId);

    await expect(refresh.healthSummary(ownerId)).resolves.toMatchObject({
      counts: { active: 1, stale: 0, error: 0 },
      failing: { temporary: 0, permanent: 0 },
    });
  });

  it("splits errors into temporary and permanent, feed by feed", async () => {
    const ownerId = await createOwner();
    const active = await followFeed(ownerId);
    const stale = await followFeed(ownerId, {
      lastSuccessfulFetchAt: new Date(Date.now() - 45 * DAY_MS),
    });
    const temporary = await followFeed(ownerId, { health: "error" });
    const permanent = await followFeed(ownerId, {
      health: "error",
      likelyPermanentFailureAt: new Date(),
    });

    const summary = await refresh.healthSummary(ownerId);

    expect(summary.counts).toEqual({ active: 1, stale: 1, error: 2 });
    expect(summary.failing).toEqual({ temporary: 1, permanent: 1 });
    expect(summary.feeds).toEqual(
      expect.arrayContaining([
        {
          feedId: active,
          health: "active",
          permanent: false,
          lastCheckedAt: null,
        },
        {
          feedId: stale,
          health: "stale",
          permanent: false,
          lastCheckedAt: null,
        },
        {
          feedId: temporary,
          health: "error",
          permanent: false,
          lastCheckedAt: null,
        },
        {
          feedId: permanent,
          health: "error",
          permanent: true,
          lastCheckedAt: null,
        },
      ]),
    );
    expect(summary.feeds).toHaveLength(4);
  });

  it("never counts a feed the reader does not follow", async () => {
    const ownerId = await createOwner();
    await followFeed(await createOwner(), { health: "error" });

    await expect(refresh.healthSummary(ownerId)).resolves.toEqual({
      counts: { active: 0, stale: 0, error: 0 },
      failing: { temporary: 0, permanent: 0 },
      feeds: [],
    });
  });
});
