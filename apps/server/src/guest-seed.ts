import { normalizeCanonicalUrl } from "@feedline-monorepo/feed-ingestion";

import sampleFeeds from "../../../data/sample-feeds.json";

/**
 * The curated manifest is read twice: here, to seed a guest dashboard, and by
 * the web app's starter packs during onboarding. These constants state that
 * coupling so a change to the manifest fails loudly in one place instead of
 * quietly giving the two readers different collections.
 */
export const CURATED_CATEGORY_COUNT = 5;
export const CURATED_FEED_COUNT = 19;

export type GuestSeedFeed = {
  title: string;
  feedUrl: string;
  siteUrl: string | null;
  description: string | null;
  categoryName: string;
};

export type GuestSeed = {
  categories: Array<{ name: string }>;
  feeds: GuestSeedFeed[];
};

type GuestSeedManifest = {
  categories?: Array<{
    name?: unknown;
    feeds?: Array<{
      title?: unknown;
      feedUrl?: unknown;
      siteUrl?: unknown;
      description?: unknown;
    }>;
  }>;
};

export function getCuratedGuestSeed(manifest: unknown): GuestSeed {
  const source = manifest as GuestSeedManifest;
  if (
    !Array.isArray(source.categories) ||
    source.categories.length !== CURATED_CATEGORY_COUNT
  ) {
    throw new Error(
      `Guest feed manifest must contain ${CURATED_CATEGORY_COUNT} categories`,
    );
  }

  const categories: Array<{ name: string }> = [];
  const feeds: GuestSeedFeed[] = [];
  const seenUrls = new Set<string>();

  for (const category of source.categories) {
    if (typeof category.name !== "string" || !Array.isArray(category.feeds)) {
      throw new Error("Guest feed manifest contains an invalid category");
    }
    categories.push({ name: category.name });

    for (const sourceFeed of category.feeds) {
      if (
        typeof sourceFeed.title !== "string" ||
        typeof sourceFeed.feedUrl !== "string"
      ) {
        throw new Error("Guest feed manifest contains an invalid feed");
      }
      const feedUrl = normalizeCanonicalUrl(sourceFeed.feedUrl);
      if (!feedUrl || seenUrls.has(feedUrl)) continue;
      seenUrls.add(feedUrl);
      feeds.push({
        title: sourceFeed.title,
        feedUrl,
        siteUrl:
          typeof sourceFeed.siteUrl === "string" ? sourceFeed.siteUrl : null,
        description:
          typeof sourceFeed.description === "string"
            ? sourceFeed.description
            : null,
        categoryName: category.name,
      });
    }
  }

  if (feeds.length !== CURATED_FEED_COUNT) {
    throw new Error(
      `Guest feed manifest must contain ${CURATED_FEED_COUNT} unique feeds`,
    );
  }
  return { categories, feeds };
}

export function createGuestSeedService(deps: {
  seed: GuestSeed;
  save: (ownerId: string, seed: GuestSeed) => Promise<string[]>;
}) {
  return {
    seed(ownerId: string) {
      return deps.save(ownerId, deps.seed);
    },
  };
}

const curatedGuestSeed = getCuratedGuestSeed(sampleFeeds);

export async function seedGuestFeeds(ownerId: string) {
  const { feedRepository } = await import("@feedline-monorepo/db");
  return createGuestSeedService({
    seed: curatedGuestSeed,
    save: async (currentOwnerId, seed) =>
      feedRepository.seedGuestFeeds({ ownerId: currentOwnerId, ...seed }),
  }).seed(ownerId);
}
