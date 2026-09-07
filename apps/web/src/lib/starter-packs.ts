import { normalizeCanonicalUrl } from "@feedline-monorepo/feed-ingestion/canonical-url";

// A named import, deliberately: the manifest also carries a `sourceOfTruth`
// link to its Linear document, and challenge reference material must not ship
// to the browser. Importing only `categories` lets the bundler drop the rest.
// `pnpm dist:guard` fails the build if it ever comes back, so do not change
// this to a default import.
import { categories as sampleCategories } from "../../../../data/sample-feeds.json";

export type StarterPackFeed = {
  title: string;
  feedUrl: string;
  siteUrl: string | null;
  description: string | null;
};

export type StarterPack = {
  /** Also the category name written to the database when the pack is added. */
  name: string;
  description: string;
  feeds: StarterPackFeed[];
};

/**
 * Editorial copy lives here rather than in the manifest: the manifest is a
 * derived asset whose authority is Linear, and these sentences describe an
 * interest to a newcomer rather than defining data. A pack whose name is not
 * listed still renders, with a count-based description.
 */
const PACK_DESCRIPTIONS: Record<string, string> = {
  Frontend: "CSS, browsers, and the craft of building for the web.",
  Design: "Interface design, research, and the thinking behind both.",
  "Backend & DevOps": "Platforms, infrastructure, and shipping to production.",
  "General Tech": "Industry writing for people who build software.",
  "AI & ML": "Practical writing on models, tooling, and what works.",
};

type StarterPackManifest = {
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

function describePack(name: string, feedCount: number): string {
  const fallback = `${feedCount} hand-picked ${feedCount === 1 ? "feed" : "feeds"}.`;
  return PACK_DESCRIPTIONS[name] ?? fallback;
}

/**
 * Reads the curated manifest into the packs offered during onboarding. Pure and
 * offline: the file ships with the app, so the picker renders without a request.
 *
 * Deduplication mirrors the guest seed, which reads the same manifest, so a
 * newcomer choosing every pack ends up with the collection a guest browses.
 * The manifest's `edgeCases` are deliberately ignored — they exist to exercise
 * OPML import and include a deliberately dead URL.
 */
export function getStarterPacks(manifest: unknown): StarterPack[] {
  if (typeof manifest !== "object" || manifest === null) return [];
  const source = manifest as StarterPackManifest;
  if (!Array.isArray(source.categories)) return [];

  const packs: StarterPack[] = [];
  const seenUrls = new Set<string>();

  for (const category of source.categories) {
    if (typeof category.name !== "string" || !Array.isArray(category.feeds)) {
      continue;
    }

    const feeds: StarterPackFeed[] = [];
    for (const feed of category.feeds) {
      if (typeof feed.title !== "string" || typeof feed.feedUrl !== "string") {
        continue;
      }
      const feedUrl = normalizeCanonicalUrl(feed.feedUrl);
      if (!feedUrl || seenUrls.has(feedUrl)) continue;
      seenUrls.add(feedUrl);
      feeds.push({
        title: feed.title,
        feedUrl,
        siteUrl: typeof feed.siteUrl === "string" ? feed.siteUrl : null,
        description:
          typeof feed.description === "string" ? feed.description : null,
      });
    }

    if (feeds.length === 0) continue;
    packs.push({
      name: category.name,
      description: describePack(category.name, feeds.length),
      feeds,
    });
  }

  return packs;
}

export const STARTER_PACKS = getStarterPacks({ categories: sampleCategories });
