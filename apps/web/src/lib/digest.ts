import type { DigestWindowReason } from "@feedline-monorepo/api/digest";

import { formatFeedDate } from "./feed-items";

/**
 * Every sentence on the digest is derived from the reason the server sent back
 * with the window, so the page cannot describe a rule other than the one that
 * produced the list it is showing.
 */

export type DigestWindowCopy = {
  /**
   * The sentence above the list. For `previous-visit` it stops short of its
   * full stop, because the page finishes it with the timestamp as a `<time>`
   * element: "…since you were last here, 1 day ago."
   */
  lead: string;
  /** Present only when the window is not simply "since you were last here". */
  note: string | null;
  /** The moment the window opens, formatted both ways. */
  startedAt: { relative: string; full: string };
};

export function describeDigestWindow(
  reason: DigestWindowReason,
  start: string | Date,
  now = new Date(),
  locale?: string | string[],
): DigestWindowCopy {
  const startedAt = formatFeedDate(start, now, locale);

  if (reason === "guest") {
    return {
      lead: "Everything that arrived in the last 24 hours.",
      note: "You are browsing as a guest, so there is no earlier visit to measure from. Sign up and Feedline picks up where you left off.",
      startedAt,
    };
  }

  if (reason === "first-visit") {
    return {
      lead: "Everything that arrived in the last 24 hours.",
      note: "This is your first visit, so there is nothing earlier to measure from yet. Next time this covers the gap since you were last here.",
      startedAt,
    };
  }

  if (reason === "capped") {
    return {
      lead: "Everything that arrived in the last seven days.",
      note: "You have been away longer than that. A fortnight of catching up is not catching up, so the digest stops at a week.",
      startedAt,
    };
  }

  return {
    lead: "Everything that arrived since you were last here",
    note: null,
    startedAt,
  };
}

/**
 * The line under the lead. It states exact totals rather than clamping at 99+:
 * a badge that reads "99+" spares the reader a number they did not ask for,
 * but here the number is the explanation for why the digest is 24 articles and
 * not 142.
 */
export function describeDigestVolume(input: {
  highlightCount: number;
  newItemCount: number;
  categoryCount: number;
}): string {
  const highlights = pluralize(input.highlightCount, "highlight");
  const articles = pluralize(input.newItemCount, "new article");
  const categories = pluralize(input.categoryCount, "category", "categories");
  return `${highlights} from ${articles} across ${categories}.`;
}

/** A section header's count: what it shows, out of what it was drawn from. */
export function describeSectionCount(shown: number, total: number): string {
  return `${shown} of ${pluralize(total, "new article")}`;
}

export type DigestEmptyState = {
  title: string;
  description: string;
  /** Which way out the empty state offers. */
  action: "follow-feeds" | "browse";
};

export function getDigestEmptyState(input: {
  hasSubscriptions: boolean;
  reason: DigestWindowReason;
  /** The relative form of the window's start, for the sentence to end on. */
  startedAt: string;
}): DigestEmptyState {
  if (!input.hasSubscriptions) {
    return {
      title: "Nothing to catch up on yet",
      description:
        "The digest fills up once you follow some sites. Pick a starter pack or add a feed and it will have something to show you.",
      action: "follow-feeds",
    };
  }

  if (input.reason === "guest" || input.reason === "first-visit") {
    return {
      title: "Nothing arrived in the last 24 hours",
      description:
        "Your feeds are quiet. Everything published before that is waiting in All Items.",
      action: "browse",
    };
  }

  return {
    title: "You missed nothing",
    description: `Nothing has arrived since you were last here, ${input.startedAt}.`,
    action: "browse",
  };
}

function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

type DigestStatefulItem = {
  id: string;
  isRead: boolean;
  isBookmarked: boolean;
};

/** The part of the cached digest that read and saved state can rewrite. */
export type DigestStateData = {
  sections: Array<{ items: DigestStatefulItem[] }>;
};

/**
 * Flips one article's read or saved state wherever it sits in the digest.
 *
 * The digest is grouped rather than paged, so it needs its own patch. It is
 * also never invalidated while the reader is on it: the window is a snapshot of
 * their visit, and a refetch would move its end forward and reshuffle the page
 * under someone halfway down it. Written as a set rather than a toggle, so a
 * double click is idempotent in the cache exactly as it is on the server.
 */
export function setDigestItemState<TData extends DigestStateData>(
  data: TData,
  itemId: string,
  patch: Partial<Omit<DigestStatefulItem, "id">>,
): TData {
  let changed = false;
  const sections = data.sections.map((section) => {
    let sectionChanged = false;
    const items = section.items.map((item) => {
      if (item.id !== itemId) return item;
      const next = { ...item, ...patch };
      if (
        next.isRead === item.isRead &&
        next.isBookmarked === item.isBookmarked
      )
        return item;
      sectionChanged = true;
      return next;
    });
    if (!sectionChanged) return section;
    changed = true;
    return { ...section, items };
  });

  return changed ? { ...data, sections } : data;
}
