import { describe, expect, it } from "vitest";

import {
  getBookmarkLabel,
  getSavedScopeDetails,
  removeSavedItem,
  setBookmarkInPages,
  setBookmarkOnItem,
} from "./bookmarks";

function item(id: string, isBookmarked = false) {
  return { id, isBookmarked };
}

function pages(...groups: Array<ReturnType<typeof item>[]>) {
  return {
    pages: groups.map((items) => ({ items })),
    pageParams: groups.map(() => null),
  };
}

describe("flipping saved state in the cache", () => {
  it("marks the item wherever it appears across pages", () => {
    const data = pages([item("a"), item("b")], [item("c")]);

    const next = setBookmarkInPages(data, "c", true);

    expect(next.pages[1]?.items[0]).toEqual({ id: "c", isBookmarked: true });
    expect(next.pages[0]?.items).toEqual(data.pages[0]?.items);
  });

  it("leaves the cache untouched when nothing would change", () => {
    const data = pages([item("a", true)]);

    // Identity, not just equality: an unchanged cache must not re-render the list.
    expect(setBookmarkInPages(data, "a", true)).toBe(data);
    expect(setBookmarkInPages(data, "missing", true)).toBe(data);
  });

  it("is idempotent, so a double click cannot toggle twice", () => {
    const data = pages([item("a")]);

    const once = setBookmarkInPages(data, "a", true);
    const twice = setBookmarkInPages(once, "a", true);

    expect(twice.pages[0]?.items[0]).toEqual({ id: "a", isBookmarked: true });
  });
});

describe("flipping saved state on one fetched article", () => {
  it("marks the article the reader is looking at", () => {
    expect(setBookmarkOnItem(item("a"), "a", true)).toEqual({
      id: "a",
      isBookmarked: true,
    });
  });

  it("leaves another article alone", () => {
    const article = item("a");

    expect(setBookmarkOnItem(article, "b", true)).toBe(article);
  });

  it("does not re-render an article already in the requested state", () => {
    const article = item("a", true);

    expect(setBookmarkOnItem(article, "a", true)).toBe(article);
  });
});

describe("removing an item from the saved list", () => {
  function savedPages(ids: string[], savedCount: number, matchCount: number) {
    return {
      pages: [{ items: ids.map((id) => ({ id })), savedCount, matchCount }],
      pageParams: [null],
    };
  }

  it("drops the row and moves both counts with it", () => {
    const next = removeSavedItem(savedPages(["a", "b"], 2, 2), "a");

    expect(next.pages[0]).toEqual({
      items: [{ id: "b" }],
      savedCount: 1,
      matchCount: 1,
    });
  });

  it("leaves the cache untouched when the row is not there", () => {
    const data = savedPages(["a"], 1, 1);

    expect(removeSavedItem(data, "missing")).toBe(data);
  });

  it("never reports a negative count", () => {
    const next = removeSavedItem(savedPages(["a"], 0, 0), "a");

    expect(next.pages[0]).toMatchObject({ savedCount: 0, matchCount: 0 });
  });
});

describe("saved list copy", () => {
  it("explains how to save when nothing has been saved", () => {
    const scope = getSavedScopeDetails({ query: "", savedCount: 0 });

    expect(scope.isSearching).toBe(false);
    expect(scope.emptyTitle).toBe("Nothing saved yet");
    expect(scope.emptyDescription).toContain("press s while reading");
  });

  it("names the query and the total when a search finds nothing", () => {
    const scope = getSavedScopeDetails({ query: "postgres", savedCount: 12 });

    expect(scope.isSearching).toBe(true);
    expect(scope.emptyTitle).toBe("No saved items match “postgres”");
    expect(scope.emptyDescription).toContain("12 saved items");
  });

  it("says there is nothing to search rather than blaming the query", () => {
    const scope = getSavedScopeDetails({ query: "postgres", savedCount: 0 });

    expect(scope.emptyDescription).toContain("not saved anything yet");
  });

  it("uses the singular for a single saved item", () => {
    const scope = getSavedScopeDetails({ query: "postgres", savedCount: 1 });

    expect(scope.emptyDescription).toContain("1 saved item in total");
  });

  it("tells a guest their list lasts only this session", () => {
    expect(
      getSavedScopeDetails({ query: "", savedCount: 0, isGuest: true })
        .description,
    ).toContain("this browser session");
    expect(
      getSavedScopeDetails({ query: "", savedCount: 0 }).description,
    ).not.toContain("browser session");
  });
});

describe("the save control's label", () => {
  it("names the item it acts on, in both directions", () => {
    expect(getBookmarkLabel("Tuning Postgres", false)).toBe(
      "Save Tuning Postgres",
    );
    expect(getBookmarkLabel("Tuning Postgres", true)).toBe(
      "Remove Tuning Postgres from saved",
    );
  });

  it("still names the item when the control shows a word of its own", () => {
    expect(
      getBookmarkLabel("Tuning Postgres", false, { hasVisibleText: true }),
    ).toBe("Save Tuning Postgres");
    expect(
      getBookmarkLabel("Tuning Postgres", true, { hasVisibleText: true }),
    ).toBe("Saved Tuning Postgres");
  });

  it.each([
    ["Save", false],
    ["Saved", true],
  ] as const)(
    "opens with the visible word %s, so speech input can reach the control",
    (visible, isBookmarked) => {
      const label = getBookmarkLabel("Tuning Postgres", isBookmarked, {
        hasVisibleText: true,
      });

      expect(label.startsWith(visible)).toBe(true);
    },
  );

  it("falls back to a name for an item that has none", () => {
    expect(getBookmarkLabel("   ", false)).toBe("Save Untitled item");
    expect(getBookmarkLabel("   ", true, { hasVisibleText: true })).toBe(
      "Saved Untitled item",
    );
  });
});
