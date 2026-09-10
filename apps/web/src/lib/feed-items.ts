export function appendUniqueItems<T extends { id: string }>(
  current: T[],
  next: T[],
) {
  const ids = new Set(current.map((item) => item.id));
  return current.concat(next.filter((item) => !ids.has(item.id)));
}

export type FeedItemDestination = {
  categoryId?: string;
  feedId?: string;
  uncategorized?: true;
};

export function getFeedItemLink(item: {
  id: string;
  hasContent: boolean;
  itemUrl: string | null;
}) {
  if (item.hasContent) {
    return {
      type: "internal" as const,
      to: "/dashboard/articles/$itemId" as const,
      itemId: item.id,
    };
  }
  return { type: "external" as const, href: item.itemUrl };
}

type NavigationSnapshot = {
  categories: Array<{
    id: string;
    name: string;
    feeds: Array<{ feedId: string; customTitle: string | null; title: string }>;
  }>;
  uncategorized: {
    feeds: Array<{ feedId: string; customTitle: string | null; title: string }>;
  };
};

/**
 * Why a list is empty, which decides what to offer.
 *
 * "Nothing is subscribed" and "subscribed, nothing fetched yet" used to share
 * one message that told a reader with feeds to go add some. They are different
 * situations with different answers, so they are different reasons.
 */
export type EmptyReason = "no-subscriptions" | "awaiting-items" | "filtered";

export function getScopeDetails(
  destination: FeedItemDestination,
  navigation: NavigationSnapshot | undefined,
  hasSubscriptions = true,
) {
  if (
    !destination.categoryId &&
    !destination.feedId &&
    !destination.uncategorized
  ) {
    return hasSubscriptions
      ? {
          title: "All Items",
          description: "Everything from your feeds, newest first.",
          emptyTitle: "Nothing has arrived yet",
          emptyDescription:
            "Your feeds are saved but have not been fetched yet. Articles appear here as each one is checked.",
          emptyReason: "awaiting-items" as EmptyReason,
          isFiltered: false,
        }
      : {
          title: "All Items",
          description: "Everything from your feeds, newest first.",
          emptyTitle: "Your reading desk is quiet",
          emptyDescription:
            "You are not following anything yet. Pick a few subjects to start with, or add a feed you already read.",
          emptyReason: "no-subscriptions" as EmptyReason,
          isFiltered: false,
        };
  }

  if (destination.uncategorized) {
    return {
      title: "Uncategorized",
      description: "Items from feeds you have not filed, newest first.",
      emptyTitle: "Nothing is waiting to be filed",
      // Nothing is missing here, so this does not apologise the way a vanished
      // destination's copy does. It is also true for a reader who follows
      // nothing yet, which "everything is filed" would not be.
      emptyDescription:
        "Feeds you add without a category appear here until you file them.",
      emptyReason: "filtered" as EmptyReason,
      isFiltered: true,
    };
  }

  if (destination.categoryId) {
    const category = navigation?.categories.find(
      (current) => current.id === destination.categoryId,
    );
    const title = category?.name ?? "This category";
    return {
      title,
      description: `Items from ${title}, newest first.`,
      emptyTitle: `No items in ${title} yet`,
      emptyDescription: category
        ? "New articles from this category will appear here after its feeds refresh."
        : "This category is no longer available. Choose another destination.",
      emptyReason: "filtered" as EmptyReason,
      isFiltered: true,
    };
  }

  const feed = [
    ...(navigation?.categories.flatMap((category) => category.feeds) ?? []),
    ...(navigation?.uncategorized.feeds ?? []),
  ].find((current) => current.feedId === destination.feedId);
  const title = feed?.customTitle || feed?.title || "This feed";
  return {
    title,
    description: `Items from ${title}, newest first.`,
    emptyTitle: `No items in ${title} yet`,
    emptyDescription: feed
      ? "New articles from this feed will appear here after it refreshes."
      : "This feed is no longer available. Choose another destination.",
    emptyReason: "filtered" as EmptyReason,
    isFiltered: true,
  };
}

export function getSourceTitle(customTitle: string | null, title: string) {
  return customTitle?.trim() || title || "Untitled feed";
}

export function getExcerpt(summary: string | null) {
  if (!summary) return "No excerpt available.";
  const text = summary
    .replace(/<[^>]*>/gu, " ")
    .replace(/&nbsp;/gu, " ")
    .replace(/&amp;/gu, "&")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/\s+/gu, " ")
    .replace(/\s+([.,!?;:])/gu, "$1")
    .trim();
  return text || "No excerpt available.";
}

export function formatFeedDate(
  value: string | Date,
  now = new Date(),
  locale?: string | string[],
) {
  const date = new Date(value);
  const differenceSeconds = (date.getTime() - now.getTime()) / 1000;
  const absoluteSeconds = Math.abs(differenceSeconds);
  const [amount, unit] =
    absoluteSeconds < 60
      ? [differenceSeconds, "second"]
      : absoluteSeconds < 3600
        ? [differenceSeconds / 60, "minute"]
        : absoluteSeconds < 86_400
          ? [differenceSeconds / 3600, "hour"]
          : absoluteSeconds < 2_592_000
            ? [differenceSeconds / 86_400, "day"]
            : absoluteSeconds < 31_536_000
              ? [differenceSeconds / 2_592_000, "month"]
              : [differenceSeconds / 31_536_000, "year"];
  const relative = new Intl.RelativeTimeFormat(locale, {
    numeric: "always",
    style: "short",
  }).format(Math.round(amount), unit as Intl.RelativeTimeFormatUnit);

  return {
    relative,
    full: new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date),
  };
}
