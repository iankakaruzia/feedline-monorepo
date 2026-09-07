import { readFileSync } from "node:fs";

import { parseOpml } from "@feedline-monorepo/feed-ingestion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  findSubscribedCanonicalUrls,
  listSubscriptionsForExport,
  resolveCategoriesByName,
  upsertFeed,
} = vi.hoisted(() => ({
  findSubscribedCanonicalUrls: vi.fn(),
  listSubscriptionsForExport: vi.fn(),
  resolveCategoriesByName: vi.fn(),
  upsertFeed: vi.fn(),
}));

// The db entrypoint validates server env on import, so the whole module is
// replaced and the pure input schemas are pulled from their own submodules —
// the same shape ingestion-router.test.ts uses.
vi.mock("@feedline-monorepo/db", async () => {
  const pagination = await import("@feedline-monorepo/db/item-pagination");
  const bookmarks = await import("@feedline-monorepo/db/bookmark-pagination");
  return {
    bookmarkRepository: { listSaved: vi.fn(), setBookmark: vi.fn() },
    savedItemsInputSchema: bookmarks.savedItemsInputSchema,
    setBookmarkInputSchema: bookmarks.setBookmarkInputSchema,
    feedRepository: {
      findSubscribedCanonicalUrls,
      listSubscriptionsForExport,
      upsertFeed,
    },
    categoryRepository: { resolveCategoriesByName },
    navigationRepository: {
      getSnapshot: vi.fn(),
      assignSubscriptionCategory: vi.fn(),
    },
    refreshRepository: { healthSummary: vi.fn(), retryFeed: vi.fn() },
    db: {},
    reindexCategories: vi.fn(),
    // Pure, and its module does not read env, so the router and the resolver
    // share the same real normalization in tests too.
    normalizeImportedCategoryName: (
      await import("@feedline-monorepo/db/category-repository")
    ).normalizeImportedCategoryName,
    itemPageInputSchema: pagination.itemPageInputSchema,
    itemDetailInputSchema: pagination.itemDetailInputSchema,
    itemNavigationInputSchema: pagination.itemNavigationInputSchema,
    markAllAsReadInputSchema: pagination.markAllAsReadInputSchema,
    setItemReadStateInputSchema: pagination.setItemReadStateInputSchema,
    undoReadStateInputSchema: pagination.undoReadStateInputSchema,
    searchItemsInputSchema: (await import("@feedline-monorepo/db/item-search"))
      .searchItemsInputSchema,
    NavigationResourceNotFoundError: class extends Error {},
    SubscriptionNotFoundError: class extends Error {},
  };
});

import { appRouter } from "./index";

function sampleOpml(): string {
  return readFileSync(
    new URL("../../../../data/sample-feeds.opml", import.meta.url),
    "utf8",
  );
}

function feedResponse(body: string) {
  return {
    ok: true as const,
    kind: "content" as const,
    status: 200,
    finalUrl: "https://example.com/feed.xml",
    canonicalUrl: null,
    body: new TextEncoder().encode(body),
    contentType: "application/rss+xml",
    etag: null,
    lastModified: null,
    retryAfterMs: null,
  };
}

const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>Example</title><link>https://example.com/</link></channel></rss>`;

function callerFor(
  options: {
    isGuest?: boolean;
    gateway?: { fetch: (input: { url: string }) => Promise<unknown> };
  } = {},
) {
  return appRouter.createCaller({
    auth: null,
    authorization: {
      ownerId: "owner-a",
      isGuest: options.isGuest ?? false,
    },
    session: {} as never,
    feedFetchGateway: options.gateway as never,
    refreshFeeds: undefined,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("opml.preview", () => {
  it("groups the supplied sample file and flags its duplicates", async () => {
    findSubscribedCanonicalUrls.mockResolvedValueOnce([]);

    const preview = await callerFor().opml.preview({ content: sampleOpml() });

    expect(preview.summary).toEqual({
      totalEntries: 25,
      uniqueEntries: 20,
      alreadySubscribed: 0,
      duplicatesInFile: 5,
      invalidUrlCount: 0,
    });
    expect(preview.groups.map((group) => group.categoryName)).toEqual([
      "Frontend",
      "Design",
      "Backend & DevOps",
      "General Tech",
      "AI & ML",
      "Subcategory",
      null,
    ]);
  });

  it("flags entries the owner already subscribes to", async () => {
    findSubscribedCanonicalUrls.mockResolvedValueOnce([
      "https://css-tricks.com/feed/",
    ]);

    const preview = await callerFor().opml.preview({ content: sampleOpml() });

    expect(preview.summary.alreadySubscribed).toBe(1);
    expect(preview.groups[0]?.entries[0]).toMatchObject({
      feedUrl: "https://css-tricks.com/feed/",
      status: "already-subscribed",
    });
  });

  it("rejects a file that is not OPML with a readable message", async () => {
    await expect(
      callerFor().opml.preview({ content: '<rss version="2.0" />' }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "That file is not an OPML subscription list.",
    });
  });

  it("tells the reader what to do about an oversized file", async () => {
    const outlines = Array.from(
      { length: 501 },
      (_unused, index) =>
        `<outline type="rss" xmlUrl="https://example.com/${index}.xml" />`,
    ).join("");

    await expect(
      callerFor().opml.preview({
        content: `<opml version="2.0"><body>${outlines}</body></opml>`,
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message:
        "That file lists more than 500 feeds. Split it and import the parts separately.",
    });
  });

  it("rejects malformed XML", async () => {
    await expect(
      callerFor().opml.preview({ content: "<opml><body>" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("refuses a guest", async () => {
    await expect(
      callerFor({ isGuest: true }).opml.preview({ content: sampleOpml() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("opml.importChunk", () => {
  it("creates the named categories and subscribes each entry under one", async () => {
    resolveCategoriesByName.mockResolvedValueOnce({
      categoryIdsByName: { frontend: "category-1" },
    });
    upsertFeed.mockResolvedValue({
      feedId: "feed-1",
      subscriptionCreated: true,
      insertedCount: 0,
      updatedCount: 0,
    });

    const result = await callerFor({
      gateway: { fetch: async () => feedResponse(rss) },
    }).opml.importChunk({
      entries: [
        { feedUrl: "https://a.example/feed.xml", categoryName: "Frontend" },
      ],
    });

    expect(resolveCategoriesByName).toHaveBeenCalledWith({
      ownerId: "owner-a",
      names: ["Frontend"],
    });
    expect(upsertFeed).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: "owner-a", categoryId: "category-1" }),
    );
    expect(result.outcomes).toEqual([
      {
        feedUrl: "https://a.example/feed.xml",
        status: "added",
        title: "Example",
        feedId: "feed-1",
      },
    ]);
  });

  it("files a feed under an over-long category name the resolver truncated", async () => {
    // The input schema allows 200 characters but a category name is capped at
    // 80, so the lookup has to use the same truncated key the resolver stored.
    const longName = `${"Extremely Long Category ".repeat(8)}tail`;
    const stored = longName.slice(0, 80).toLowerCase();
    resolveCategoriesByName.mockResolvedValueOnce({
      categoryIdsByName: { [stored]: "category-long" },
    });
    upsertFeed.mockResolvedValue({
      feedId: "feed-1",
      subscriptionCreated: true,
      insertedCount: 0,
      updatedCount: 0,
    });

    await callerFor({
      gateway: { fetch: async () => feedResponse(rss) },
    }).opml.importChunk({
      entries: [
        { feedUrl: "https://a.example/feed.xml", categoryName: longName },
      ],
    });

    expect(resolveCategoriesByName).toHaveBeenCalledWith({
      ownerId: "owner-a",
      names: [longName.slice(0, 80)],
    });
    expect(upsertFeed).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: "category-long" }),
    );
  });

  it("imports an uncategorized entry without creating a category", async () => {
    upsertFeed.mockResolvedValue({
      feedId: "feed-1",
      subscriptionCreated: true,
      insertedCount: 0,
      updatedCount: 0,
    });

    await callerFor({
      gateway: { fetch: async () => feedResponse(rss) },
    }).opml.importChunk({
      entries: [{ feedUrl: "https://a.example/feed.xml", categoryName: null }],
    });

    expect(resolveCategoriesByName).not.toHaveBeenCalled();
    expect(upsertFeed).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: null }),
    );
  });

  it("reports a dead feed as failed instead of failing the whole chunk", async () => {
    upsertFeed.mockResolvedValue({
      feedId: "feed-1",
      subscriptionCreated: true,
      insertedCount: 0,
      updatedCount: 0,
    });

    const result = await callerFor({
      gateway: {
        fetch: async ({ url }: { url: string }) =>
          url.includes("dead.example")
            ? { ok: false as const, code: "not_found" as const, status: 404 }
            : feedResponse(rss),
      },
    }).opml.importChunk({
      entries: [
        { feedUrl: "https://dead.example/feed.xml", categoryName: null },
        { feedUrl: "https://live.example/feed.xml", categoryName: null },
      ],
    });

    expect(result.outcomes[0]).toEqual({
      feedUrl: "https://dead.example/feed.xml",
      status: "failed",
      code: "not_found",
      message: "The feed URL could not be found.",
    });
    expect(result.outcomes[1]).toMatchObject({ status: "added" });
  });

  it("refuses a guest", async () => {
    await expect(
      callerFor({ isGuest: true }).opml.importChunk({
        entries: [
          { feedUrl: "https://a.example/feed.xml", categoryName: null },
        ],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("opml.export", () => {
  const exportRow = {
    title: "CSS-Tricks",
    customTitle: null,
    canonicalUrl: "https://css-tricks.com/feed/",
    siteUrl: "https://css-tricks.com/",
    description: "Tips and tricks.",
    categoryName: "Frontend",
    categoryPosition: 0,
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-07T12:30:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the owner's subscriptions as a dated OPML file", async () => {
    listSubscriptionsForExport.mockResolvedValueOnce([exportRow]);

    const result = await callerFor().opml.export();

    expect(listSubscriptionsForExport).toHaveBeenCalledWith("owner-a");
    expect(result).toMatchObject({
      filename: "feedline-subscriptions-2026-09-07.opml",
      feedCount: 1,
      categoryCount: 1,
    });
    expect(parseOpml(result.content).entries).toEqual([
      {
        title: "CSS-Tricks",
        feedUrl: "https://css-tricks.com/feed/",
        canonicalUrl: "https://css-tricks.com/feed/",
        siteUrl: "https://css-tricks.com/",
        categoryName: "Frontend",
      },
    ]);
  });

  it("lets a guest export the collection they are reading", async () => {
    listSubscriptionsForExport.mockResolvedValueOnce([exportRow]);

    const result = await callerFor({ isGuest: true }).opml.export();

    expect(result.feedCount).toBe(1);
  });

  it("returns a valid empty file for an account with no subscriptions", async () => {
    listSubscriptionsForExport.mockResolvedValueOnce([]);

    const result = await callerFor().opml.export();

    expect(result.feedCount).toBe(0);
    expect(parseOpml(result.content).entries).toEqual([]);
  });

  it("refuses an unauthenticated caller", async () => {
    await expect(
      appRouter
        .createCaller({
          auth: null,
          authorization: null,
          session: null,
          feedFetchGateway: undefined as never,
          refreshFeeds: undefined,
        })
        .opml.export(),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
