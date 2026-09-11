import { describe, expect, it } from "vitest";

import { createSubscriptionService } from "./subscriptions";

const parsedFeed = {
  format: "rss2" as const,
  title: "Example Feed",
  description: "A useful feed",
  siteUrl: "https://example.com/",
  iconUrl: null,
  entries: [],
  diagnostics: [],
};

describe("subscription service", () => {
  it("fetches, parses, and returns resolved metadata for a new subscription", async () => {
    const saved: Array<Record<string, unknown>> = [];
    const service = createSubscriptionService({
      gateway: {
        fetch: async () => ({
          ok: true as const,
          kind: "content" as const,
          status: 200,
          finalUrl: "https://example.com/feed.xml",
          canonicalUrl: null,
          body: new Uint8Array([1]),
          contentType: "application/rss+xml",
          etag: null,
          lastModified: null,
          retryAfterMs: null,
        }),
      },
      parse: () => parsedFeed,
      repository: {
        upsertFeed: async (input) => {
          saved.push(input);
          return {
            feedId: "feed-1",
            insertedCount: 0,
            updatedCount: 0,
            subscriptionCreated: true,
          };
        },
      },
    });

    await expect(
      service.subscribe({
        ownerId: "owner-1",
        url: "https://example.com/feed",
      }),
    ).resolves.toEqual({
      status: "added",
      feedId: "feed-1",
      title: "Example Feed",
      description: "A useful feed",
      canonicalUrl: "https://example.com/feed.xml",
      siteUrl: "https://example.com/",
      iconUrl: "https://example.com/favicon.ico",
    });
    expect(saved[0]).toMatchObject({
      ownerId: "owner-1",
      sourceUrl: "https://example.com/feed.xml",
      parsedFeed,
      // The validating fetch is a successful fetch, and the feed is told so.
      fetchedAt: expect.any(Date),
    });
  });

  it("uses a permanent redirect as the saved source URL", async () => {
    let sourceUrl = "";
    const service = createSubscriptionService({
      gateway: {
        fetch: async () => ({
          ok: true as const,
          kind: "content" as const,
          status: 200,
          finalUrl: "https://example.com/new.xml",
          canonicalUrl: "https://example.com/new.xml",
          body: new Uint8Array(),
          contentType: "application/rss+xml",
          etag: null,
          lastModified: null,
          retryAfterMs: null,
        }),
      },
      parse: () => parsedFeed,
      repository: {
        upsertFeed: async (input) => {
          sourceUrl = input.sourceUrl;
          return {
            feedId: "feed-1",
            insertedCount: 0,
            updatedCount: 0,
            subscriptionCreated: false,
          };
        },
      },
    });

    await service.subscribe({
      ownerId: "owner-1",
      url: "https://example.com/old",
    });

    expect(sourceUrl).toBe("https://example.com/new.xml");
  });

  it("classifies an existing subscription without creating another record", async () => {
    const service = createSubscriptionService({
      gateway: {
        fetch: async () => ({
          ok: true as const,
          kind: "content" as const,
          status: 200,
          finalUrl: "https://example.com/feed.xml",
          canonicalUrl: null,
          body: new Uint8Array(),
          contentType: "application/rss+xml",
          etag: null,
          lastModified: null,
          retryAfterMs: null,
        }),
      },
      parse: () => parsedFeed,
      repository: {
        upsertFeed: async () => ({
          feedId: "feed-1",
          insertedCount: 0,
          updatedCount: 0,
          subscriptionCreated: false,
        }),
      },
    });

    await expect(
      service.subscribe({
        ownerId: "owner-1",
        url: "https://example.com/feed",
      }),
    ).resolves.toMatchObject({ status: "duplicate", feedId: "feed-1" });
  });

  it.each([
    ["timeout", "The feed took too long to respond."],
    ["not_found", "The feed URL could not be found."],
  ] as const)(
    "maps %s to a specific validation message",
    async (code, message) => {
      const service = createSubscriptionService({
        gateway: {
          fetch: async () => ({
            ok: false as const,
            code,
            url: "https://example.com",
          }),
        },
        parse: () => parsedFeed,
        repository: {
          upsertFeed: async () => {
            throw new Error("not called");
          },
        },
      });

      await expect(
        service.subscribe({ ownerId: "owner-1", url: "https://example.com" }),
      ).rejects.toMatchObject({ code, message });
    },
  );

  it("reports non-feed content with a specific validation message", async () => {
    const service = createSubscriptionService({
      gateway: {
        fetch: async () => ({
          ok: true as const,
          kind: "content" as const,
          status: 200,
          finalUrl: "https://example.com",
          canonicalUrl: null,
          body: new Uint8Array(),
          contentType: "text/html",
          etag: null,
          lastModified: null,
          retryAfterMs: null,
        }),
      },
      parse: () => {
        throw Object.assign(new Error("not a feed"), {
          code: "unsupported_format",
        });
      },
      repository: {
        upsertFeed: async () => {
          throw new Error("not called");
        },
      },
    });

    await expect(
      service.subscribe({ ownerId: "owner-1", url: "https://example.com" }),
    ).rejects.toMatchObject({
      code: "unsupported_format",
      message: "That URL does not contain an RSS or Atom feed.",
    });
  });

  it("forwards a requested category to the feed upsert", async () => {
    const saved: Array<Record<string, unknown>> = [];
    const service = createSubscriptionService({
      gateway: {
        fetch: async () => ({
          ok: true as const,
          kind: "content" as const,
          status: 200,
          finalUrl: "https://example.com/feed.xml",
          canonicalUrl: null,
          body: new Uint8Array([1]),
          contentType: "application/rss+xml",
          etag: null,
          lastModified: null,
          retryAfterMs: null,
        }),
      },
      parse: () => parsedFeed,
      repository: {
        upsertFeed: async (input) => {
          saved.push(input);
          return {
            feedId: "feed-1",
            insertedCount: 0,
            updatedCount: 0,
            subscriptionCreated: true,
          };
        },
      },
    });

    await service.subscribe({
      ownerId: "owner-1",
      url: "https://example.com/feed",
      categoryId: "11111111-1111-4111-8111-111111111111",
    });

    expect(saved[0]).toMatchObject({
      categoryId: "11111111-1111-4111-8111-111111111111",
    });
  });
});
