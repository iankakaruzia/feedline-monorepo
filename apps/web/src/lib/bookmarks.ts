type BookmarkableItem = { id: string; isBookmarked: boolean };

type CachedPages<TItem, TPage extends { items: TItem[] }, TParam> = {
  pages: TPage[];
  pageParams: TParam[];
};

/**
 * Flips one item's saved state everywhere it is cached.
 *
 * The same article appears in the item list, in search results and in the saved
 * list, so a toggle has to reach every page the reader might currently be looking
 * at. Written as a set rather than a toggle, so a double click is idempotent in the
 * cache exactly as it is on the server.
 */
export function setBookmarkInPages<
  TItem extends BookmarkableItem,
  TPage extends { items: TItem[] },
  TParam,
>(
  data: CachedPages<TItem, TPage, TParam>,
  itemId: string,
  isBookmarked: boolean,
): CachedPages<TItem, TPage, TParam> {
  let changed = false;
  const pages = data.pages.map((page) => {
    const items = page.items.map((item) => {
      if (item.id !== itemId || item.isBookmarked === isBookmarked) return item;
      changed = true;
      return { ...item, isBookmarked };
    });
    return { ...page, items } as TPage;
  });

  if (!changed) return data;
  return { pages, pageParams: data.pageParams };
}

/**
 * Flips saved state on a single fetched article.
 *
 * The reader loads one item rather than a page of them, so it needs its own
 * transform — without it, saving from the reader leaves the control it was pressed
 * on showing the old state until the next fetch.
 */
export function setBookmarkOnItem<
  TItem extends { id: string; isBookmarked: boolean },
>(item: TItem, itemId: string, isBookmarked: boolean): TItem {
  if (item.id !== itemId || item.isBookmarked === isBookmarked) return item;
  return { ...item, isBookmarked };
}

/**
 * Drops an item from the saved list and keeps the running total honest.
 *
 * Unsaving from the saved list removes the row rather than dimming it, so the count
 * beside the heading has to move with it or the page contradicts itself while the
 * undo window is open.
 */
export function removeSavedItem<
  TItem extends { id: string },
  TPage extends { items: TItem[]; savedCount: number; matchCount: number },
  TParam,
>(
  data: CachedPages<TItem, TPage, TParam>,
  itemId: string,
): CachedPages<TItem, TPage, TParam> {
  const present = data.pages.some((page) =>
    page.items.some((item) => item.id === itemId),
  );
  if (!present) return data;

  return {
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.filter((item) => item.id !== itemId),
      savedCount: Math.max(0, page.savedCount - 1),
      matchCount: Math.max(0, page.matchCount - 1),
    })),
    pageParams: data.pageParams,
  };
}

/**
 * The heading and empty-state copy for the saved list.
 *
 * Kept as data next to its tests, the way `getScopeDetails` is, because the wording
 * is the part of an empty state most worth getting right and least worth rereading a
 * component to check.
 */
export function getSavedScopeDetails({
  query,
  savedCount,
  isGuest = false,
}: {
  query: string;
  savedCount: number;
  isGuest?: boolean;
}) {
  const description = isGuest
    ? "Articles you kept to read later. They stay for this browser session — create an account to keep them for good."
    : "Articles you kept to read later, newest save first.";

  if (query) {
    return {
      description,
      emptyTitle: `No saved items match “${query}”`,
      emptyDescription:
        savedCount > 0
          ? `Check the spelling, or try fewer words. You have ${savedCount} saved ${savedCount === 1 ? "item" : "items"} in total.`
          : "You have not saved anything yet, so there is nothing to search.",
      isSearching: true,
    };
  }

  return {
    description,
    emptyTitle: "Nothing saved yet",
    emptyDescription:
      "Save an article with the bookmark button on any item, or press s while reading one. Saved articles stay here even if you unsubscribe from their feed.",
    isSearching: false,
  };
}

/**
 * The label a save control announces, which has to name the item it acts on —
 * otherwise the split pane offers a row of "Save <article>" buttons beside one
 * bare "Save" and no way to tell what the last one saves.
 *
 * A control that shows a word has to open its name with that same word, or speech
 * input cannot reach it by what it says (WCAG 2.5.3 Label in Name). That rules out
 * the more actionable removal phrasing there, so direction is left to aria-pressed.
 * An icon-only control carries no visible word and takes the clearer wording.
 */
export function getBookmarkLabel(
  title: string,
  isBookmarked: boolean,
  { hasVisibleText = false }: { hasVisibleText?: boolean } = {},
) {
  const name = title.trim() || "Untitled item";
  if (hasVisibleText) return isBookmarked ? `Saved ${name}` : `Save ${name}`;
  return isBookmarked ? `Remove ${name} from saved` : `Save ${name}`;
}
