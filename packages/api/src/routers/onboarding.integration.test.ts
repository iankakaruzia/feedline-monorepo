import { randomUUID } from "node:crypto";

import { db } from "@feedline-monorepo/db";
import {
  category,
  feed,
  subscription,
  user,
  userPreference,
} from "@feedline-monorepo/db/schema/index";
import {
  createGateway,
  response,
} from "@feedline-monorepo/feed-ingestion/fetch-gateway.test-helpers";
import { eq, like } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { appRouter } from "./index";

const owners: string[] = [];
const run = randomUUID();

const rss = (title: string) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title><link>https://example.com/</link></channel></rss>`;

/**
 * `feed` rows are global and keyed by canonical URL, so every host is rehomed
 * under a per-run domain: a test must never write to a row real seed data owns.
 */
function feedUrl(name: string) {
  return `https://${name}.${run}.example/feed.xml`;
}

const gateway = createGateway(
  {
    request: async ({ url }) =>
      url.hostname.startsWith("dead.")
        ? response(404, "not found")
        : response(200, rss(`Feed for ${url.hostname}`), {
            "content-type": "application/rss+xml",
          }),
  },
  { maxResponseBytes: 4096, timeoutMs: 1000 },
);

async function createOwner(isGuest = false) {
  const ownerId = `onboarding-${randomUUID()}`;
  owners.push(ownerId);
  await db.insert(user).values({
    id: ownerId,
    name: ownerId,
    email: `${ownerId}@example.test`,
    emailVerified: true,
    isAnonymous: isGuest,
  });
  return ownerId;
}

function callerFor(ownerId: string, isGuest = false) {
  return appRouter.createCaller({
    auth: null,
    authorization: { ownerId, isGuest },
    session: {} as never,
    feedFetchGateway: gateway,
    refreshFeeds: undefined,
  });
}

let ownerId = "";

beforeEach(async () => {
  ownerId = await createOwner();
});

afterAll(async () => {
  for (const id of owners) {
    await db.delete(user).where(eq(user.id, id));
  }
  // `feed` rows are global and outlive their subscribers, so deleting the test
  // users leaves them behind in a database other suites share. Every URL this
  // file creates carries the run id, which makes them safe to remove once the
  // owners are gone; items and fetch attempts cascade with them.
  await db.delete(feed).where(like(feed.canonicalUrl, `%${run}%`));
  await db.$client.end();
});

describe("onboarding completion", () => {
  it("is null for a reader who has never seen onboarding", async () => {
    const snapshot = await callerFor(ownerId).preferences.get();
    expect(snapshot.onboardingCompletedAt).toBeNull();
  });

  it("records completion and creates the preference row if it is missing", async () => {
    const caller = callerFor(ownerId);
    const snapshot = await caller.preferences.completeOnboarding();

    expect(snapshot.onboardingCompletedAt).not.toBeNull();
    expect(await caller.preferences.get()).toMatchObject({
      onboardingCompletedAt: snapshot.onboardingCompletedAt,
    });
  });

  it("keeps the first completion when called again", async () => {
    const caller = callerFor(ownerId);
    const first = await caller.preferences.completeOnboarding();
    const second = await caller.preferences.completeOnboarding();

    // Monotonic: skipping twice must not look like skipping later.
    expect(second.onboardingCompletedAt).toBe(first.onboardingCompletedAt);
  });

  it("does not bump the revision the category mutations depend on", async () => {
    const caller = callerFor(ownerId);
    const before = await caller.preferences.get();
    const after = await caller.preferences.completeOnboarding();

    // Completion cannot conflict, so it must not invalidate a revision another
    // tab is holding for an optimistic category update.
    expect(after.revision).toBe(before.revision);
  });

  it("stays inside one owner", async () => {
    const otherOwnerId = await createOwner();
    await callerFor(ownerId).preferences.completeOnboarding();

    const other = await callerFor(otherOwnerId).preferences.get();
    expect(other.onboardingCompletedAt).toBeNull();
  });

  it("is closed to guests, who never onboard", async () => {
    const guestOwnerId = await createOwner(true);
    await expect(
      callerFor(guestOwnerId, true).preferences.completeOnboarding(),
    ).rejects.toThrow(/Create an account/);
  });
});

describe("onboarding starter packs", () => {
  it("subscribes a pack and files it under the pack's category", async () => {
    const caller = callerFor(ownerId);

    const result = await caller.onboarding.addFeeds({
      entries: [
        { feedUrl: feedUrl("alpha"), categoryName: "Frontend" },
        { feedUrl: feedUrl("beta"), categoryName: "Frontend" },
        { feedUrl: feedUrl("gamma"), categoryName: "Design" },
      ],
    });

    expect(result.outcomes.map((outcome) => outcome.status)).toEqual([
      "added",
      "added",
      "added",
    ]);

    const categories = await db
      .select({ name: category.name })
      .from(category)
      .where(eq(category.ownerId, ownerId));
    expect(categories.map((row) => row.name).sort()).toEqual([
      "Design",
      "Frontend",
    ]);

    const subscriptions = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(eq(subscription.ownerId, ownerId));
    expect(subscriptions).toHaveLength(3);
  });

  it("reports a dead feed instead of failing the whole pack", async () => {
    const caller = callerFor(ownerId);

    const result = await caller.onboarding.addFeeds({
      entries: [
        { feedUrl: feedUrl("alive"), categoryName: "AI & ML" },
        { feedUrl: "https://dead.example/feed.xml", categoryName: "AI & ML" },
      ],
    });

    const statuses = result.outcomes.map((outcome) => outcome.status);
    expect(statuses).toContain("added");
    expect(statuses).toContain("failed");

    const subscriptions = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(eq(subscription.ownerId, ownerId));
    expect(subscriptions).toHaveLength(1);
  });

  it("reports a repeat as a duplicate rather than subscribing twice", async () => {
    const caller = callerFor(ownerId);
    const url = feedUrl("repeated");

    await caller.onboarding.addFeeds({
      entries: [{ feedUrl: url, categoryName: "Frontend" }],
    });
    const again = await caller.onboarding.addFeeds({
      entries: [{ feedUrl: url, categoryName: "Frontend" }],
    });

    expect(again.outcomes[0]?.status).toBe("duplicate");
    const subscriptions = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(eq(subscription.ownerId, ownerId));
    expect(subscriptions).toHaveLength(1);
  });

  it("is closed to guests, who read the curated collection", async () => {
    const guestOwnerId = await createOwner(true);
    await expect(
      callerFor(guestOwnerId, true).onboarding.addFeeds({
        entries: [{ feedUrl: feedUrl("nope"), categoryName: null }],
      }),
    ).rejects.toThrow(/Create an account/);
  });

  it("leaves the preference row untouched when no category is named", async () => {
    const caller = callerFor(ownerId);
    await caller.onboarding.addFeeds({
      entries: [{ feedUrl: feedUrl("loose"), categoryName: null }],
    });

    const rows = await db
      .select({ revision: userPreference.revision })
      .from(userPreference)
      .where(eq(userPreference.ownerId, ownerId));
    expect(rows[0]?.revision ?? 0).toBe(0);
  });
});
