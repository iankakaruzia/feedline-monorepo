import { randomUUID } from "node:crypto";

import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { db } from ".";
import { createBookmarkRepository } from "./bookmark-repository";
import { createFeedRepository } from "./feed-repository";
import { HIGHLIGHT_START, HIGHLIGHT_STOP } from "./item-search";
import { bookmark, feed, feedItem, subscription, user } from "./schema";

const repository = createBookmarkRepository(db);
const feeds = createFeedRepository(db);

const ownerId = `per47-owner-${randomUUID()}`;
const otherOwnerId = `per47-other-${randomUUID()}`;
const guestOwnerId = `per47-guest-${randomUUID()}`;
const ownerIds = [ownerId, otherOwnerId, guestOwnerId];

let primaryFeedId: string;
let droppedFeedId: string;
const itemIds: Record<string, string> = {};

/**
 * Publication dates deliberately run counter to the order these are saved in, so a
 * test that passes under one sort cannot pass under the other by accident.
 */
const articles = [
  {
    key: "indexing",
    title: "Tuning Postgres indexes",
    summary: "<p>A guide to indexing strategies for large tables.</p>",
    publishedAt: "2026-01-10T12:00:00.000Z",
  },
  {
    key: "diacritic",
    title: "Le café des développeurs",
    summary: "Notes from a naïve reading.",
    publishedAt: "2026-03-01T12:00:00.000Z",
  },
  {
    key: "undated",
    title: "Undated kubernetes note",
    summary: "This item never carried a publication date.",
    publishedAt: null,
  },
  {
    key: "unread",
    title: "Something else entirely",
    summary: "No shared vocabulary with the others.",
    publishedAt: "2026-02-01T12:00:00.000Z",
  },
  {
    key: "forged",
    title: `Ordinary ${HIGHLIGHT_START}forged${HIGHLIGHT_STOP} postgres headline`,
    summary: "Nothing special about this ordinary article.",
    publishedAt: "2026-02-15T12:00:00.000Z",
  },
  {
    key: "dropped",
    title: "Kept from a feed later removed",
    summary: "Saved while still subscribed.",
    publishedAt: "2026-02-20T12:00:00.000Z",
  },
] as const;

async function createOwner(id: string, isAnonymous = false) {
  await db.insert(user).values({
    id,
    name: id,
    email: `${id}@example.test`,
    emailVerified: false,
    isAnonymous,
  });
}

/** Saves an item directly, so a fixture is not built out of the code under test. */
async function save(owner: string, key: string, savedAt: string) {
  await db.insert(bookmark).values({
    ownerId: owner,
    itemId: itemIds[key] as string,
    createdAt: new Date(savedAt),
  });
}

function titles(page: { items: Array<{ title: string }> }) {
  return page.items.map((item) => item.title);
}

beforeAll(async () => {
  await Promise.all([
    createOwner(ownerId),
    createOwner(otherOwnerId),
    createOwner(guestOwnerId, true),
  ]);

  const [primary, dropped] = await db
    .insert(feed)
    .values([
      {
        canonicalUrl: `https://per47.example/primary-${randomUUID()}.xml`,
        title: "Primary source",
      },
      {
        canonicalUrl: `https://per47.example/dropped-${randomUUID()}.xml`,
        title: "Dropped source",
      },
    ])
    .returning({ id: feed.id });
  if (!primary || !dropped) throw new Error("Expected two feeds");
  primaryFeedId = primary.id;
  droppedFeedId = dropped.id;

  await db.insert(subscription).values([
    { ownerId, feedId: primaryFeedId, customTitle: "My primary" },
    { ownerId, feedId: droppedFeedId },
    { ownerId: guestOwnerId, feedId: primaryFeedId },
    { ownerId: otherOwnerId, feedId: primaryFeedId },
  ]);

  const inserted = await db
    .insert(feedItem)
    .values(
      articles.map((article) => ({
        feedId: article.key === "dropped" ? droppedFeedId : primaryFeedId,
        identityKind: "guid" as const,
        identityValue: `per47-${article.key}-${randomUUID()}`,
        title: article.title,
        summary: article.summary,
        publishedAt: article.publishedAt ? new Date(article.publishedAt) : null,
      })),
    )
    .returning({ id: feedItem.id, identityValue: feedItem.identityValue });

  for (const row of inserted) {
    const key = row.identityValue.split("-")[1];
    if (key) itemIds[key] = row.id;
  }
});

afterAll(async () => {
  await db
    .delete(feedItem)
    .where(inArray(feedItem.feedId, [primaryFeedId, droppedFeedId]));
  await db.delete(user).where(inArray(user.id, ownerIds));
  await db.delete(feed).where(inArray(feed.id, [primaryFeedId, droppedFeedId]));
  await db.$client.end();
});

beforeEach(async () => {
  await db.delete(bookmark).where(inArray(bookmark.ownerId, ownerIds));
});

describe("saving and removing", () => {
  it("saves an item the reader follows and reports where it landed", async () => {
    const result = await repository.setBookmark({
      ownerId,
      itemId: itemIds.indexing as string,
      bookmarked: true,
    });

    expect(result).toMatchObject({
      itemId: itemIds.indexing,
      bookmarked: true,
      savedCount: 1,
    });
    expect(result.savedAt).toBeInstanceOf(Date);
  });

  it("treats a repeated save as the same save, not a second one", async () => {
    const first = await repository.setBookmark({
      ownerId,
      itemId: itemIds.indexing as string,
      bookmarked: true,
    });
    const second = await repository.setBookmark({
      ownerId,
      itemId: itemIds.indexing as string,
      bookmarked: true,
    });

    expect(second.savedCount).toBe(1);
    expect(second.savedAt).toEqual(first.savedAt);
  });

  it("treats a repeated removal as already removed rather than an error", async () => {
    await save(ownerId, "indexing", "2026-04-01T10:00:00.000Z");

    const first = await repository.setBookmark({
      ownerId,
      itemId: itemIds.indexing as string,
      bookmarked: false,
    });
    const second = await repository.setBookmark({
      ownerId,
      itemId: itemIds.indexing as string,
      bookmarked: false,
    });

    expect(first.savedAt).toEqual(new Date("2026-04-01T10:00:00.000Z"));
    expect(second.savedAt).toBeNull();
    expect(second.savedCount).toBe(0);
  });

  it("returns a removed item to the place it held when undone", async () => {
    await save(ownerId, "indexing", "2026-04-01T10:00:00.000Z");
    await save(ownerId, "unread", "2026-04-02T10:00:00.000Z");

    const removed = await repository.setBookmark({
      ownerId,
      itemId: itemIds.indexing as string,
      bookmarked: false,
    });
    await repository.setBookmark({
      ownerId,
      itemId: itemIds.indexing as string,
      bookmarked: true,
      savedAt: removed.savedAt?.toISOString(),
    });

    // Restored beneath the newer save rather than on top of it.
    expect(titles(await repository.listSaved(ownerId, {}))).toEqual([
      "Something else entirely",
      "Tuning Postgres indexes",
    ]);
  });

  it("refuses to save an item from a feed the reader does not follow", async () => {
    await expect(
      repository.setBookmark({
        ownerId: otherOwnerId,
        itemId: itemIds.dropped as string,
        bookmarked: true,
      }),
    ).rejects.toThrow("Feed item was not found");
  });

  it("still lets a reader discard an item saved before unsubscribing", async () => {
    await save(ownerId, "dropped", "2026-04-01T10:00:00.000Z");
    await db.delete(subscription).where(eq(subscription.feedId, droppedFeedId));

    await expect(
      repository.setBookmark({
        ownerId,
        itemId: itemIds.dropped as string,
        bookmarked: false,
      }),
    ).resolves.toMatchObject({ bookmarked: false, savedCount: 0 });

    await db
      .insert(subscription)
      .values({ ownerId, feedId: droppedFeedId })
      .onConflictDoNothing();
  });
});

describe("owner isolation", () => {
  it("never shows one reader another reader's saves", async () => {
    await save(otherOwnerId, "indexing", "2026-04-01T10:00:00.000Z");
    await save(ownerId, "unread", "2026-04-01T10:00:00.000Z");

    expect(titles(await repository.listSaved(ownerId, {}))).toEqual([
      "Something else entirely",
    ]);
    expect(titles(await repository.listSaved(otherOwnerId, {}))).toEqual([
      "Tuning Postgres indexes",
    ]);
  });

  it("scopes a guest to their own saves on a shared feed", async () => {
    await save(guestOwnerId, "indexing", "2026-04-01T10:00:00.000Z");

    expect(await repository.countSaved(guestOwnerId)).toBe(1);
    expect(await repository.countSaved(ownerId)).toBe(0);
  });
});

describe("ordering and paging", () => {
  beforeEach(async () => {
    await save(ownerId, "indexing", "2026-04-01T10:00:00.000Z");
    await save(ownerId, "diacritic", "2026-04-02T10:00:00.000Z");
    await save(ownerId, "undated", "2026-04-03T10:00:00.000Z");
    await save(ownerId, "unread", "2026-04-04T10:00:00.000Z");
  });

  it("puts the most recently saved item first by default", async () => {
    expect(titles(await repository.listSaved(ownerId, {}))).toEqual([
      "Something else entirely",
      "Undated kubernetes note",
      "Le café des développeurs",
      "Tuning Postgres indexes",
    ]);
  });

  it("orders by publication date on request, filing undated items by arrival", async () => {
    const page = await repository.listSaved(ownerId, { sort: "published" });

    // The undated note sorts by receivedAt, which defaults to now, so it leads.
    expect(titles(page)).toEqual([
      "Undated kubernetes note",
      "Le café des développeurs",
      "Something else entirely",
      "Tuning Postgres indexes",
    ]);
  });

  it.each(["saved", "published"] as const)(
    "pages through the %s order without repeating or dropping a row",
    async (sort) => {
      const first = await repository.listSaved(ownerId, { sort, limit: 2 });
      expect(first.items).toHaveLength(2);
      expect(first.nextCursor).not.toBeNull();

      const second = await repository.listSaved(ownerId, {
        sort,
        limit: 2,
        cursor: first.nextCursor,
      });

      expect(second.nextCursor).toBeNull();
      expect([...titles(first), ...titles(second)]).toEqual(
        titles(await repository.listSaved(ownerId, { sort })),
      );
    },
  );

  it("breaks a tie in save time on the item, so a page boundary is stable", async () => {
    await db.delete(bookmark).where(eq(bookmark.ownerId, ownerId));
    await save(ownerId, "indexing", "2026-04-01T10:00:00.000Z");
    await save(ownerId, "diacritic", "2026-04-01T10:00:00.000Z");
    await save(ownerId, "unread", "2026-04-01T10:00:00.000Z");

    const first = await repository.listSaved(ownerId, { limit: 2 });
    const second = await repository.listSaved(ownerId, {
      limit: 2,
      cursor: first.nextCursor,
    });

    expect([...titles(first), ...titles(second)]).toHaveLength(3);
    expect(new Set([...titles(first), ...titles(second)]).size).toBe(3);
  });

  it("refuses a cursor taken under the other sort", async () => {
    const first = await repository.listSaved(ownerId, { limit: 2 });

    await expect(
      repository.listSaved(ownerId, {
        sort: "published",
        limit: 2,
        cursor: first.nextCursor,
      }),
    ).rejects.toThrow("Invalid saved cursor");
  });
});

describe("searching within saved items", () => {
  beforeEach(async () => {
    await save(ownerId, "indexing", "2026-04-01T10:00:00.000Z");
    await save(ownerId, "diacritic", "2026-04-02T10:00:00.000Z");
    await save(ownerId, "undated", "2026-04-03T10:00:00.000Z");
    await save(ownerId, "unread", "2026-04-04T10:00:00.000Z");
  });

  it("matches a partial trailing word so results arrive while typing", async () => {
    expect(
      titles(await repository.listSaved(ownerId, { query: "postg" })),
    ).toEqual(["Tuning Postgres indexes"]);
  });

  it("stems, so a search for one form finds another", async () => {
    expect(
      titles(await repository.listSaved(ownerId, { query: "index " })),
    ).toContain("Tuning Postgres indexes");
  });

  it("folds diacritics", async () => {
    expect(
      titles(await repository.listSaved(ownerId, { query: "cafe " })),
    ).toEqual(["Le café des développeurs"]);
  });

  it("keeps the chosen order rather than reordering by relevance", async () => {
    await save(ownerId, "forged", "2026-04-05T10:00:00.000Z");

    // The newer save leads even though the older item is the stronger title match.
    expect(
      titles(await repository.listSaved(ownerId, { query: "postgres " })),
    ).toEqual([
      `Ordinary ${HIGHLIGHT_START}forged${HIGHLIGHT_STOP} postgres headline`,
      "Tuning Postgres indexes",
    ]);
  });

  it("counts matches separately from the whole saved list", async () => {
    const page = await repository.listSaved(ownerId, { query: "postgres " });

    expect(page.matchCount).toBe(1);
    expect(page.savedCount).toBe(4);
  });

  it("reports the saved total even when the query can match nothing", async () => {
    const page = await repository.listSaved(ownerId, { query: "!!!" });

    expect(page.items).toEqual([]);
    expect(page.matchCount).toBe(0);
    expect(page.savedCount).toBe(4);
  });

  it("marks the matched term and strips tags from the excerpt", async () => {
    const [item] = (await repository.listSaved(ownerId, { query: "postg" }))
      .items;

    expect(item?.titleHighlight).toBe(
      `Tuning ${HIGHLIGHT_START}Postgres${HIGHLIGHT_STOP} indexes`,
    );
    expect(item?.summaryHighlight).toBe(
      "A guide to indexing strategies for large tables.",
    );
  });

  it("does not let a feed forge a highlight of its own", async () => {
    await save(ownerId, "forged", "2026-04-05T10:00:00.000Z");
    const page = await repository.listSaved(ownerId, { query: "ordinary " });
    const forged = page.items.find((item) =>
      item.title.includes("forged"),
    )?.titleHighlight;

    expect(forged).toBe(
      `${HIGHLIGHT_START}Ordinary${HIGHLIGHT_STOP} forged postgres headline`,
    );
  });

  it("returns plain text with no sentinels when nothing is being searched", async () => {
    const [item] = (await repository.listSaved(ownerId, { sort: "saved" }))
      .items;

    expect(item?.titleHighlight).toBe("Something else entirely");
    expect(item?.titleHighlight).not.toContain(HIGHLIGHT_START);
  });
});

describe("saved items and their source", () => {
  it("prefers the reader's own title for the source", async () => {
    await save(ownerId, "indexing", "2026-04-01T10:00:00.000Z");

    const [item] = (await repository.listSaved(ownerId, {})).items;
    expect(item?.sourceTitle).toBe("My primary");
  });

  it("keeps an item readable and listed after its feed is unsubscribed", async () => {
    await save(ownerId, "dropped", "2026-04-01T10:00:00.000Z");
    await db.delete(subscription).where(eq(subscription.feedId, droppedFeedId));

    const [listed] = (await repository.listSaved(ownerId, {})).items;
    expect(listed?.title).toBe("Kept from a feed later removed");
    // Falls back to the canonical feed title now that no subscription names it.
    expect(listed?.sourceTitle).toBe("Dropped source");

    const article = await feeds.getItem(ownerId, itemIds.dropped as string);
    expect(article).toMatchObject({
      title: "Kept from a feed later removed",
      isBookmarked: true,
    });

    await db
      .insert(subscription)
      .values({ ownerId, feedId: droppedFeedId })
      .onConflictDoNothing();
  });

  it("does not open an unsaved article from a feed the reader dropped", async () => {
    await db.delete(subscription).where(eq(subscription.feedId, droppedFeedId));

    await expect(
      feeds.getItem(ownerId, itemIds.dropped as string),
    ).resolves.toBeNull();

    await db
      .insert(subscription)
      .values({ ownerId, feedId: droppedFeedId })
      .onConflictDoNothing();
  });

  it("reports saved state on the feed list and on search results", async () => {
    await save(ownerId, "indexing", "2026-04-01T10:00:00.000Z");

    const listed = (await feeds.listItems(ownerId, {})).items.find(
      (item) => item.id === itemIds.indexing,
    );
    const found = (
      await feeds.searchItems(ownerId, { query: "indexes " })
    ).items.find((item) => item.id === itemIds.indexing);

    expect(listed?.isBookmarked).toBe(true);
    expect(found?.isBookmarked).toBe(true);
  });

  it("leaves unsaved items unmarked", async () => {
    const listed = (await feeds.listItems(ownerId, {})).items.find(
      (item) => item.id === itemIds.unread,
    );

    expect(listed?.isBookmarked).toBe(false);
  });
});
