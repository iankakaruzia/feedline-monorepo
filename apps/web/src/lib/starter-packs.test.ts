import { describe, expect, it } from "vitest";

import { getStarterPacks, STARTER_PACKS } from "./starter-packs";

describe("starter packs", () => {
  it("offers the curated collection a guest browses", () => {
    // Pinned against apps/server/src/guest-seed.ts, which reads the same
    // manifest and asserts CURATED_CATEGORY_COUNT / CURATED_FEED_COUNT. If the
    // manifest changes, both readers should fail, not just one.
    expect(STARTER_PACKS).toHaveLength(5);
    expect(STARTER_PACKS.flatMap((pack) => pack.feeds)).toHaveLength(19);
    expect(STARTER_PACKS.map((pack) => pack.name)).toEqual([
      "Frontend",
      "Design",
      "Backend & DevOps",
      "General Tech",
      "AI & ML",
    ]);
  });

  it("gives every pack a description", () => {
    for (const pack of STARTER_PACKS) {
      expect(pack.description.length).toBeGreaterThan(0);
    }
  });

  it("ignores the manifest edge cases, including the deliberately dead feed", () => {
    const urls = STARTER_PACKS.flatMap((pack) =>
      pack.feeds.map((feed) => feed.feedUrl),
    );
    expect(urls).not.toContain(
      "https://example.com/this-feed-does-not-exist.xml",
    );
  });

  it("keeps the first occurrence when a feed repeats across packs", () => {
    const packs = getStarterPacks({
      categories: [
        {
          name: "Frontend",
          feeds: [
            { title: "Shared", feedUrl: "https://example.com/feed.xml" },
            { title: "Only here", feedUrl: "https://example.com/other.xml" },
          ],
        },
        {
          name: "Design",
          feeds: [
            { title: "Shared again", feedUrl: "https://example.com/feed.xml" },
          ],
        },
      ],
    });

    expect(packs).toHaveLength(1);
    expect(packs[0]?.name).toBe("Frontend");
    expect(packs[0]?.feeds.map((feed) => feed.title)).toEqual([
      "Shared",
      "Only here",
    ]);
  });

  it("describes an unlisted pack by its size", () => {
    const packs = getStarterPacks({
      categories: [
        {
          name: "Gardening",
          feeds: [{ title: "One", feedUrl: "https://example.com/one.xml" }],
        },
      ],
    });

    expect(packs[0]?.description).toBe("1 hand-picked feed.");
  });

  it("skips malformed categories and feeds rather than throwing", () => {
    const packs = getStarterPacks({
      categories: [
        { name: 42, feeds: [] },
        { name: "No feeds key" },
        {
          name: "Partly usable",
          feeds: [
            { title: "Missing url" },
            { feedUrl: "https://example.com/missing-title.xml" },
            { title: "Fine", feedUrl: "https://example.com/fine.xml" },
            { title: "Not a url", feedUrl: "not-a-url" },
          ],
        },
      ],
    });

    expect(packs).toHaveLength(1);
    expect(packs[0]?.feeds.map((feed) => feed.title)).toEqual(["Fine"]);
  });

  it("returns nothing for a manifest without categories", () => {
    expect(getStarterPacks({})).toEqual([]);
    expect(getStarterPacks(null)).toEqual([]);
  });
});
