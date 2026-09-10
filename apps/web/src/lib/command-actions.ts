import { type FeedLayout, LAYOUT_OPTIONS } from "./layout-preference";

/** The parts of the navigation snapshot the palette reads. */
export type CommandNavigation = {
  categories: Array<{
    id: string;
    name: string;
    feeds: Array<{ feedId: string; title: string; customTitle: string | null }>;
  }>;
  uncategorized: {
    feeds: Array<{ feedId: string; title: string; customTitle: string | null }>;
  };
};

export type CommandRoute =
  | "/dashboard"
  | "/digest"
  | "/saved"
  | "/search"
  | "/feeds";

/** What running an action does. Data, not a closure, so the list stays testable. */
export type CommandTarget =
  | { kind: "route"; to: CommandRoute }
  | { kind: "category"; categoryId: string }
  | { kind: "uncategorized" }
  | { kind: "feed"; feedId: string }
  | { kind: "layout"; layout: FeedLayout };

export type CommandAction = {
  /** Unique across every group, so the palette can key and compare by it. */
  value: string;
  label: string;
  /** A word about the action, shown to the right of the label. */
  hint?: string;
  target: CommandTarget;
};

export type CommandGroup = { value: string; items: CommandAction[] };

const DESTINATIONS: Array<{ label: string; to: CommandRoute }> = [
  { label: "All items", to: "/dashboard" },
  { label: "Digest", to: "/digest" },
  { label: "Saved", to: "/saved" },
  { label: "Search", to: "/search" },
  { label: "Feeds", to: "/feeds" },
];

function feedLabel(feed: { title: string; customTitle: string | null }) {
  return feed.customTitle ?? feed.title;
}

/**
 * Everything Cmd/Ctrl+K can reach, grouped as it is shown.
 *
 * The palette is a way to get somewhere and a way to change how items are laid
 * out — no action here changes anything that would need undoing, which is what
 * lets Enter on a highlighted row be safe at typing speed.
 *
 * A group with nothing in it is left out rather than rendered empty: a reader
 * with no categories should not have to scroll past a heading promising some.
 */
export function buildCommandGroups({
  navigation,
  layout,
  isSplitAvailable,
}: {
  navigation: CommandNavigation | undefined;
  layout: FeedLayout;
  isSplitAvailable: boolean;
}): CommandGroup[] {
  const groups: CommandGroup[] = [
    {
      value: "Go to",
      items: DESTINATIONS.map(({ label, to }) => ({
        value: `route:${to}`,
        label,
        target: { kind: "route", to },
      })),
    },
  ];

  const categories = navigation?.categories ?? [];
  const uncategorizedFeeds = navigation?.uncategorized.feeds ?? [];
  // Uncategorized sits with the categories because that is where the sidebar
  // puts it, and it is listed only when it holds something — the same rule that
  // leaves an empty group out.
  const categoryItems: CommandAction[] = [
    ...categories.map((category) => ({
      value: `category:${category.id}`,
      label: category.name,
      target: { kind: "category" as const, categoryId: category.id },
    })),
    ...(uncategorizedFeeds.length > 0
      ? [
          {
            value: "uncategorized",
            label: "Uncategorized",
            target: { kind: "uncategorized" as const },
          },
        ]
      : []),
  ];
  if (categoryItems.length > 0) {
    groups.push({ value: "Categories", items: categoryItems });
  }

  // One map over both lists, so a feed appears once whichever list it came from.
  const feeds = new Map<string, string>();
  for (const category of categories) {
    for (const feed of category.feeds) feeds.set(feed.feedId, feedLabel(feed));
  }
  for (const feed of uncategorizedFeeds) {
    feeds.set(feed.feedId, feedLabel(feed));
  }

  if (feeds.size > 0) {
    groups.push({
      value: "Feeds",
      items: [...feeds]
        .map(([feedId, label]) => ({
          value: `feed:${feedId}`,
          label,
          target: { kind: "feed" as const, feedId },
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    });
  }

  groups.push({
    value: "Layout",
    items: LAYOUT_OPTIONS.map((option) => ({
      value: `layout:${option.value}`,
      label: option.label,
      hint: layoutHint(option.value, layout, isSplitAvailable),
      target: { kind: "layout", layout: option.value },
    })),
  });

  return groups;
}

function layoutHint(
  option: FeedLayout,
  current: FeedLayout,
  isSplitAvailable: boolean,
): string | undefined {
  if (option === current) return "Current";
  if (option === "split" && !isSplitAvailable) return "Needs a wider window";
  return undefined;
}
