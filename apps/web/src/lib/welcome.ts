import { entryKey, type SelectionGroup } from "./feed-selection";
import { STARTER_PACKS, type StarterPack } from "./starter-packs";

/** Feeds sent per request; the server accepts up to eight. */
export const ADD_CHUNK_SIZE = 4;

export type PackEntry = { feedUrl: string; categoryName: string | null };

/**
 * Adapts packs to the shape the shared selection algebra works on. A pack's
 * feeds are its entries; the algebra needs nothing else about them.
 */
export function packGroups(packs: readonly StarterPack[]): SelectionGroup[] {
  return packs.map((pack) => ({ entries: pack.feeds }));
}

/** The curated packs, mapped once: the catalog never changes at runtime. */
export const STARTER_PACK_GROUPS = packGroups(STARTER_PACKS);

/**
 * The pack name becomes the category name, so a reader who takes Frontend and
 * Design lands with those two categories already in the sidebar rather than a
 * single undifferentiated list.
 */
export function selectedPackEntries(
  selection: ReadonlySet<string>,
  packs: readonly StarterPack[],
): PackEntry[] {
  const entries: PackEntry[] = [];
  packs.forEach((pack, packIndex) => {
    pack.feeds.forEach((feed, feedIndex) => {
      if (!selection.has(entryKey(packIndex, feedIndex))) return;
      entries.push({ feedUrl: feed.feedUrl, categoryName: pack.name });
    });
  });
  return entries;
}

export function addProgressMessage(completed: number, total: number): string {
  return completed >= total
    ? `Finished adding ${total} feeds`
    : `Added ${completed} of ${total} feeds`;
}

/**
 * Counts subscriptions in the navigation snapshot the shell already holds, so
 * deciding whether to onboard costs no extra request.
 */
export function countNavigationFeeds(
  navigation:
    | {
        categories: Array<{ feeds: readonly unknown[] }>;
        uncategorized: { feeds: readonly unknown[] };
      }
    | undefined,
): number {
  if (!navigation) return 0;
  return (
    navigation.categories.reduce(
      (total, category) => total + category.feeds.length,
      0,
    ) + navigation.uncategorized.feeds.length
  );
}

/**
 * Onboarding is offered once, to a registered reader who has nothing to read
 * and has not already dealt with it.
 *
 * Guests are excluded because they already browse the curated collection, and
 * because a converted guest arrives with those subscriptions migrated — the
 * feed count covers that case without a rule of its own. Completion is read
 * from the server rather than inferred from the feed count, so a reader who
 * deliberately skipped is not asked again on their next visit.
 */
export function shouldStartOnboarding({
  isGuest,
  feedCount,
  onboardingCompletedAt,
}: {
  isGuest: boolean;
  feedCount: number;
  onboardingCompletedAt: string | null;
}): boolean {
  if (isGuest) return false;
  if (onboardingCompletedAt !== null) return false;
  return feedCount === 0;
}
