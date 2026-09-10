import { randomUUID } from "node:crypto";

import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from ".";
import { createFeedRepository } from "./feed-repository";
import {
  HIGHLIGHT_START,
  HIGHLIGHT_STOP,
  SEARCH_RESULT_WINDOW,
} from "./item-search";
import {
  category,
  feed,
  feedItem,
  itemReadState,
  subscription,
  user,
} from "./schema";

const repository = createFeedRepository(db);

const ownerId = `per52-owner-${randomUUID()}`;
const otherOwnerId = `per52-other-${randomUUID()}`;
const guestOwnerId = `per52-guest-${randomUUID()}`;
const ownerIds = [ownerId, otherOwnerId, guestOwnerId];

let frontendCategoryId: string;
let primaryFeedId: string;
let secondaryFeedId: string;
const itemIds: Record<string, string> = {};

/** Every article the owner can reach, so each assertion names its own expectation. */
const articles = [
  {
    key: "indexing",
    title: "Tuning Postgres indexes",
    summary: "<p>A guide to indexing strategies for large tables.</p>",
    publishedAt: "2026-03-10T12:00:00.000Z",
  },
  {
    key: "summaryOnly",
    title: "Weekly roundup",
    summary: "Assorted links, one of which mentions postgres in passing.",
    publishedAt: "2026-03-11T12:00:00.000Z",
  },
  {
    key: "diacritic",
    title: "Le café des développeurs",
    summary: "Notes from a naïve reading of the résumé.",
    publishedAt: "2026-02-01T12:00:00.000Z",
  },
  {
    key: "entities",
    title: "Rust &amp; Go &lt;compared&gt;",
    summary: "Benchmarks&nbsp;of concurrency primitives.",
    publishedAt: "2026-01-15T12:00:00.000Z",
  },
  {
    key: "forged",
    title: `Ordinary ${HIGHLIGHT_START}forged${HIGHLIGHT_STOP} headline`,
    summary: "Nothing special about this ordinary article.",
    publishedAt: "2026-01-20T12:00:00.000Z",
  },
  {
    key: "undated",
    title: "Undated postgres note",
    summary: "This item never carried a publication date.",
    publishedAt: null,
  },
  {
    key: "longsummary",
    title: "A very long dispatch",
    summary: `${"Filler prose that carries no search terms at all. ".repeat(12)}The buried mention of kubernetes sits far past the fold.`,
    publishedAt: "2026-01-05T12:00:00.000Z",
  },
  {
    key: "otherFeed",
    title: "Postgres on the secondary feed",
    summary: "Lives on a feed in no category.",
    publishedAt: "2026-03-12T12:00:00.000Z",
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

beforeAll(async () => {
  await Promise.all([
    createOwner(ownerId),
    createOwner(otherOwnerId),
    createOwner(guestOwnerId, true),
  ]);

  const [primaryFeed, secondaryFeed] = await db
    .insert(feed)
    .values([
      {
        canonicalUrl: `https://per52.example/primary-${randomUUID()}.xml`,
        title: "Primary source",
      },
      {
        canonicalUrl: `https://per52.example/secondary-${randomUUID()}.xml`,
        title: "Secondary source",
      },
    ])
    .returning({ id: feed.id });
  if (!primaryFeed || !secondaryFeed) throw new Error("Expected two feeds");
  primaryFeedId = primaryFeed.id;
  secondaryFeedId = secondaryFeed.id;

  const [frontend] = await db
    .insert(category)
    .values({
      ownerId,
      name: "Frontend",
      normalizedName: "frontend",
      position: 1,
    })
    .returning({ id: category.id });
  if (!frontend) throw new Error("Expected a category");
  frontendCategoryId = frontend.id;

  await db.insert(subscription).values([
    { ownerId, feedId: primaryFeedId, categoryId: frontendCategoryId },
    { ownerId, feedId: secondaryFeedId },
    // The guest subscribes to the same canonical feed; scope must still separate them.
    { ownerId: guestOwnerId, feedId: primaryFeedId },
    { ownerId: otherOwnerId, feedId: secondaryFeedId },
  ]);

  const inserted = await db
    .insert(feedItem)
    .values(
      articles.map((article) => ({
        feedId: article.key === "otherFeed" ? secondaryFeedId : primaryFeedId,
        identityKind: "guid" as const,
        identityValue: `per52-${article.key}-${randomUUID()}`,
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
    .where(inArray(feedItem.feedId, [primaryFeedId, secondaryFeedId]));
  await db.delete(user).where(inArray(user.id, ownerIds));
  await db
    .delete(feed)
    .where(inArray(feed.id, [primaryFeedId, secondaryFeedId]));
  await db.$client.end();
});

function titles(page: { items: Array<{ title: string }> }) {
  return page.items.map((item) => item.title);
}

describe("searchItems matching", () => {
  it("finds items by a whole word in the title", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "indexes ",
    });
    expect(titles(page)).toContain("Tuning Postgres indexes");
  });

  it("matches a partial trailing word so results arrive while typing", async () => {
    const page = await repository.searchItems(ownerId, { query: "postg" });
    expect(titles(page)).toContain("Tuning Postgres indexes");
  });

  it("folds case", async () => {
    const page = await repository.searchItems(ownerId, { query: "POSTGRES " });
    expect(titles(page)).toContain("Tuning Postgres indexes");
  });

  it("folds diacritics in both directions", async () => {
    const unaccented = await repository.searchItems(ownerId, {
      query: "cafe ",
    });
    expect(titles(unaccented)).toContain("Le café des développeurs");

    const accented = await repository.searchItems(ownerId, { query: "naïve " });
    expect(titles(accented)).toContain("Le café des développeurs");
  });

  it("stems so a different word form still matches", async () => {
    const page = await repository.searchItems(ownerId, { query: "index " });
    expect(titles(page)).toContain("Tuning Postgres indexes");
  });

  it("searches the summary as well as the title", async () => {
    const page = await repository.searchItems(ownerId, { query: "roundup " });
    expect(titles(page)).toContain("Weekly roundup");
  });

  it("ranks a title match above a summary-only mention", async () => {
    const page = await repository.searchItems(ownerId, { query: "postgres " });
    const ranked = titles(page);
    expect(ranked.indexOf("Tuning Postgres indexes")).toBeLessThan(
      ranked.indexOf("Weekly roundup"),
    );
  });

  it("returns nothing for a query with no lexemes instead of failing", async () => {
    const page = await repository.searchItems(ownerId, { query: "!!! ???" });
    expect(page.items).toEqual([]);
    expect(page.totalCount).toBe(0);
  });

  it("handles quoted phrases, negation, and a query at the length cap", async () => {
    const phrase = await repository.searchItems(ownerId, {
      query: '"postgres indexes" ',
    });
    expect(titles(phrase)).toContain("Tuning Postgres indexes");

    const negated = await repository.searchItems(ownerId, {
      query: "postgres -roundup ",
    });
    expect(titles(negated)).not.toContain("Weekly roundup");

    const longest = await repository.searchItems(ownerId, {
      query: `postgres ${"z".repeat(240)}`,
    });
    expect(longest.items).toEqual([]);
  });

  it("treats special characters as text rather than tsquery operators", async () => {
    for (const query of ["<script>", "a & b | c", "':*", "\\", "%_"]) {
      await expect(repository.searchItems(ownerId, { query })).resolves.toEqual(
        expect.objectContaining({ items: expect.any(Array) }),
      );
    }
  });
});

describe("searchItems highlighting", () => {
  it("delimits matched terms in the title and summary", async () => {
    const page = await repository.searchItems(ownerId, { query: "indexing " });
    const hit = page.items.find(
      (item) => item.title === "Tuning Postgres indexes",
    );
    expect(hit?.titleHighlight).toBe(
      `Tuning Postgres ${HIGHLIGHT_START}indexes${HIGHLIGHT_STOP}`,
    );
    expect(hit?.summaryHighlight).toContain(
      `${HIGHLIGHT_START}indexing${HIGHLIGHT_STOP}`,
    );
  });

  it("strips HTML tags and decodes entities in highlighted text", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "benchmarks ",
    });
    const hit = page.items.find((item) => item.title.startsWith("Rust"));
    expect(hit?.titleHighlight).toBe("Rust & Go <compared>");
    expect(hit?.summaryHighlight).not.toContain("&nbsp;");
  });

  it("strips delimiters from source text so a feed cannot forge a highlight", async () => {
    const page = await repository.searchItems(ownerId, { query: "ordinary " });
    const hit = page.items.find((item) => item.title.includes("forged"));
    expect(hit?.titleHighlight).toBe(
      `${HIGHLIGHT_START}Ordinary${HIGHLIGHT_STOP} forged headline`,
    );
  });

  it("windows a long summary around the match and marks it as cut", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "kubernetes ",
    });
    const hit = page.items.find(
      (item) => item.title === "A very long dispatch",
    );
    expect(hit?.summaryHighlight.startsWith("…")).toBe(true);
    expect(hit?.summaryHighlight).toContain(
      `${HIGHLIGHT_START}kubernetes${HIGHLIGHT_STOP}`,
    );
    // The window is far shorter than the summary it came from.
    expect(hit?.summaryHighlight.length).toBeLessThan(400);
  });

  it("keeps the plain title alongside the highlighted one", async () => {
    const page = await repository.searchItems(ownerId, { query: "indexing " });
    const hit = page.items.find(
      (item) => item.title === "Tuning Postgres indexes",
    );
    expect(hit?.title).toBe("Tuning Postgres indexes");
  });
});

describe("searchItems scope", () => {
  it("never returns items from another owner's subscriptions", async () => {
    const page = await repository.searchItems(otherOwnerId, {
      query: "indexing ",
    });
    expect(page.items).toEqual([]);
    expect(page.totalCount).toBe(0);
  });

  it("scopes a guest to their own subscriptions on a shared feed", async () => {
    const guest = await repository.searchItems(guestOwnerId, {
      query: "postgres ",
    });
    expect(titles(guest)).toContain("Tuning Postgres indexes");
    // The guest does not subscribe to the secondary feed.
    expect(titles(guest)).not.toContain("Postgres on the secondary feed");
  });

  it("filters by feed", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "postgres ",
      feedId: secondaryFeedId,
    });
    expect(titles(page)).toEqual(["Postgres on the secondary feed"]);
  });

  it("filters by category", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "postgres ",
      categoryId: frontendCategoryId,
    });
    expect(titles(page)).not.toContain("Postgres on the secondary feed");
    expect(titles(page)).toContain("Tuning Postgres indexes");
  });

  it("returns an empty scope for a destination that no longer exists", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "postgres ",
      categoryId: randomUUID(),
    });
    expect(page.items).toEqual([]);
  });

  it("reports read state for the searching owner", async () => {
    await db.insert(itemReadState).values({
      ownerId,
      itemId: itemIds.indexing as string,
      isRead: true,
    });
    const page = await repository.searchItems(ownerId, { query: "indexing " });
    expect(
      page.items.find((item) => item.title === "Tuning Postgres indexes")
        ?.isRead,
    ).toBe(true);

    const guest = await repository.searchItems(guestOwnerId, {
      query: "indexing ",
    });
    expect(
      guest.items.find((item) => item.title === "Tuning Postgres indexes")
        ?.isRead,
    ).toBe(false);

    await db.delete(itemReadState).where(eq(itemReadState.ownerId, ownerId));
  });
});

describe("searchItems date range", () => {
  it("filters to an inclusive range", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "postgres ",
      from: "2026-03-10",
      to: "2026-03-11",
    });
    expect(titles(page).sort()).toEqual([
      "Tuning Postgres indexes",
      "Weekly roundup",
    ]);
  });

  it("includes items published on the end date itself", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "indexing ",
      from: "2026-03-10",
      to: "2026-03-10",
    });
    expect(titles(page)).toEqual(["Tuning Postgres indexes"]);
  });

  it("keeps undated items by falling back to when they were received", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const page = await repository.searchItems(ownerId, {
      query: "undated ",
      from: today,
    });
    expect(titles(page)).toEqual(["Undated postgres note"]);
  });
});

describe("searchItems ordering and paging", () => {
  it("orders by recency when asked, newest first", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "postgres ",
      sort: "newest",
    });
    const dates = page.items.map((item) =>
      (item.publishedAt ?? item.receivedAt).getTime(),
    );
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
  });

  it("pages forward with a cursor and stops at the end", async () => {
    const first = await repository.searchItems(ownerId, {
      query: "postgres ",
      limit: 2,
    });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();

    const second = await repository.searchItems(ownerId, {
      query: "postgres ",
      limit: 2,
      cursor: first.nextCursor,
    });
    const overlap = second.items.filter((item) =>
      first.items.some((earlier) => earlier.id === item.id),
    );
    expect(overlap).toEqual([]);
  });

  it("reports the total match count independently of the page size", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "postgres ",
      limit: 1,
    });
    expect(page.items).toHaveLength(1);
    expect(page.totalCount).toBeGreaterThan(1);
    expect(page.truncated).toBe(false);
  });

  it("rejects a cursor once the query changes", async () => {
    const first = await repository.searchItems(ownerId, {
      query: "postgres ",
      limit: 1,
    });
    await expect(
      repository.searchItems(ownerId, {
        query: "indexing ",
        limit: 1,
        cursor: first.nextCursor,
      }),
    ).rejects.toThrow("Invalid search cursor");
  });

  it("rejects a cursor once a filter changes", async () => {
    const first = await repository.searchItems(ownerId, {
      query: "postgres ",
      limit: 1,
    });
    await expect(
      repository.searchItems(ownerId, {
        query: "postgres ",
        limit: 1,
        feedId: secondaryFeedId,
        cursor: first.nextCursor,
      }),
    ).rejects.toThrow("Invalid search cursor");
  });

  it("rejects a malformed cursor", async () => {
    await expect(
      repository.searchItems(ownerId, {
        query: "postgres ",
        cursor: "nonsense",
      }),
    ).rejects.toThrow("Invalid search cursor");
  });

  it("never pages past the result window", async () => {
    const page = await repository.searchItems(ownerId, {
      query: "postgres ",
      limit: 100,
    });
    expect(page.totalCount).toBeLessThanOrEqual(SEARCH_RESULT_WINDOW);
    expect(page.nextCursor).toBeNull();
  });
});

describe("searchItems validation", () => {
  it("rejects a feed and a category together", async () => {
    await expect(
      repository.searchItems(ownerId, {
        query: "postgres ",
        feedId: primaryFeedId,
        categoryId: frontendCategoryId,
      }),
    ).rejects.toThrow(/feed, a category, or uncategorized/i);
  });

  it("rejects an empty query", async () => {
    await expect(
      repository.searchItems(ownerId, { query: "   " }),
    ).rejects.toThrow();
  });
});
