import { describe, expect, it, vi } from "vitest";

import sampleFeeds from "../../../data/sample-feeds.json";
import { createGuestSeedService, getCuratedGuestSeed } from "./guest-seed";

describe("curated guest seed", () => {
  it("keeps the five supplied categories and 19 unique curated feeds in order", () => {
    const seed = getCuratedGuestSeed(sampleFeeds);

    expect(seed.categories.map((category) => category.name)).toEqual([
      "Frontend",
      "Design",
      "Backend & DevOps",
      "General Tech",
      "AI & ML",
    ]);
    expect(seed.feeds).toHaveLength(19);
    expect(new Set(seed.feeds.map((feed) => feed.feedUrl)).size).toBe(19);
    expect(seed.feeds.at(-1)?.title).toBe("Hugging Face Blog");
  });

  it("deduplicates feed URLs without changing the first category order", () => {
    const manifest = structuredClone(sampleFeeds);
    const firstFeed = manifest.categories[0]?.feeds[0];
    if (!firstFeed) throw new Error("Expected a sample feed");
    manifest.categories[1]?.feeds.push({
      ...firstFeed,
      feedUrl: `${firstFeed.feedUrl}#fragment`,
    });
    const seed = getCuratedGuestSeed(manifest);

    expect(seed.feeds).toHaveLength(19);
    expect(seed.feeds[0]).toMatchObject({
      title: "CSS-Tricks",
      categoryName: "Frontend",
    });
  });
});

describe("guest seed service", () => {
  it("seeds metadata before returning feed IDs for refresh", async () => {
    const seed = getCuratedGuestSeed(sampleFeeds);
    const save = vi.fn(async () =>
      seed.feeds.map((_, index) => `feed-${index}`),
    );
    const service = createGuestSeedService({ save, seed });

    await expect(service.seed("guest-owner")).resolves.toEqual(
      seed.feeds.map((_, index) => `feed-${index}`),
    );
    expect(save).toHaveBeenCalledWith("guest-owner", seed);
  });
});
