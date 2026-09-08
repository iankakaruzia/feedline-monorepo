/**
 * The digest's two rules, kept pure so they can be read and tested without a
 * database: which window "since your last visit" means, and which articles
 * fill it.
 */

/** Highlights one digest holds. Enough to be worth reading, few enough to finish. */
export const DIGEST_LIMIT = 24;

/**
 * Articles one source may contribute. Without it a publisher that posted
 * fourteen times overnight would be the whole of its category.
 */
export const DIGEST_PER_SOURCE_CAP = 2;

/** A reader with no earlier visit is shown the day behind them. */
const FIRST_VISIT_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * The furthest back a window reaches. Someone returning from a fortnight away
 * is not helped by a fortnight of catching up, and the selection would be a
 * sample of ancient news rather than of what they missed.
 */
const MAX_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Why the window starts where it does. The page's explanation is derived from
 * this, so the copy cannot drift from the rule that produced the list.
 *
 * `guest` is its own reason rather than a flavour of `first-visit`: a guest
 * identity dies with the browser session, so there is never an earlier visit
 * to measure from and saying "your first visit" would imply a second one is
 * being kept.
 */
export type DigestWindowReason =
  | "previous-visit"
  | "first-visit"
  | "capped"
  | "guest";

export type DigestWindow = {
  start: Date;
  end: Date;
  reason: DigestWindowReason;
};

export function resolveDigestWindow(input: {
  now: Date;
  previousVisitEndedAt: Date | null;
  isGuest: boolean;
}): DigestWindow {
  const end = input.now;

  if (input.isGuest) {
    return {
      start: new Date(end.getTime() - FIRST_VISIT_WINDOW_MS),
      end,
      reason: "guest",
    };
  }

  if (!input.previousVisitEndedAt) {
    return {
      start: new Date(end.getTime() - FIRST_VISIT_WINDOW_MS),
      end,
      reason: "first-visit",
    };
  }

  const cap = new Date(end.getTime() - MAX_WINDOW_MS);
  if (input.previousVisitEndedAt < cap) {
    return { start: cap, end, reason: "capped" };
  }

  return { start: input.previousVisitEndedAt, end, reason: "previous-visit" };
}

export type DigestSelectionItem = {
  id: string;
  feedId: string;
  publishedAt: Date | null;
  receivedAt: Date;
};

export type DigestSelectionSection<TItem extends DigestSelectionItem> = {
  categoryId: string | null;
  items: TItem[];
};

/**
 * The instant an article is filed under. `feed_repository` files items the
 * same way, so an article with no publication date sorts by when it arrived
 * rather than dropping out of the ordering.
 */
function itemInstant(item: DigestSelectionItem): number {
  return (item.publishedAt ?? item.receivedAt).getTime();
}

function byNewestFirst(left: DigestSelectionItem, right: DigestSelectionItem) {
  const difference = itemInstant(right) - itemInstant(left);
  return difference === 0 ? right.id.localeCompare(left.id) : difference;
}

/**
 * Round-robins across the sources in one section, newest first, taking at most
 * `perSourceCap` from each. The result is that section's whole capacity: the
 * selection below can never want more from it than this.
 */
function buildSectionQueue<TItem extends DigestSelectionItem>(
  items: TItem[],
  perSourceCap: number,
): TItem[] {
  const bySource = new Map<string, TItem[]>();
  for (const item of [...items].sort(byNewestFirst)) {
    const source = bySource.get(item.feedId);
    if (source) {
      if (source.length < perSourceCap) source.push(item);
    } else {
      bySource.set(item.feedId, [item]);
    }
  }

  const queue: TItem[] = [];
  for (let round = 0; round < perSourceCap; round += 1) {
    for (const source of bySource.values()) {
      const item = source[round];
      if (item) queue.push(item);
    }
  }
  return queue;
}

/**
 * Fills the digest one slot at a time, sections in order, skipping any that
 * has run out. That single loop is the whole balancing rule: every category
 * with something new gets an equal share, and a category that cannot use its
 * share leaves it to the busier ones. No ranking, no scoring, no arithmetic to
 * get wrong — with capacities of 31, 2, 9, 58 and 4 and twenty-four slots it
 * settles on 6 / 2 / 6 / 6 / 4.
 *
 * Selection round-robins across sources; presentation is newest first, because
 * a section is a handful of rows and a reader scanning one expects recency.
 */
export function selectDigestHighlights<TItem extends DigestSelectionItem>(
  sections: Array<DigestSelectionSection<TItem>>,
  options: { limit?: number; perSourceCap?: number } = {},
): Array<DigestSelectionSection<TItem>> {
  const limit = options.limit ?? DIGEST_LIMIT;
  const perSourceCap = options.perSourceCap ?? DIGEST_PER_SOURCE_CAP;

  const shares = sections.map((section) => ({
    categoryId: section.categoryId,
    queue: buildSectionQueue(section.items, perSourceCap),
    taken: 0,
  }));

  let remaining = limit;
  let placedThisRound = true;
  while (remaining > 0 && placedThisRound) {
    placedThisRound = false;
    for (const share of shares) {
      if (remaining === 0) break;
      if (share.taken >= share.queue.length) continue;
      share.taken += 1;
      remaining -= 1;
      placedThisRound = true;
    }
  }

  return shares
    .map((share) => ({
      categoryId: share.categoryId,
      items: share.queue.slice(0, share.taken).sort(byNewestFirst),
    }))
    .filter((section) => section.items.length > 0);
}
