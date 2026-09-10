import { describe, expect, it } from "vitest";
import {
  appendUniqueItems,
  formatFeedDate,
  getExcerpt,
  getScopeDetails,
  getSourceTitle,
} from "./feed-items";

describe("feed item presentation helpers", () => {
  it("deduplicates rows when a repeated page contains an existing item", () => {
    expect(
      appendUniqueItems([{ id: "a" }], [{ id: "a" }, { id: "b" }]),
    ).toEqual([{ id: "a" }, { id: "b" }]);
  });

  it("falls back to useful source and excerpt text", () => {
    expect(getSourceTitle(null, "Feed title")).toBe("Feed title");
    expect(getExcerpt("<p>Read <strong>this</strong>.</p>")).toBe("Read this.");
    expect(getExcerpt(null)).toBe("No excerpt available.");
  });

  it("formats a publication date with a relative label and full date", () => {
    const result = formatFeedDate(
      "2026-08-26T11:00:00.000Z",
      new Date("2026-08-26T12:00:00.000Z"),
      "en-US",
    );

    expect(result.relative).toBe("1 hr. ago");
    expect(result.full).toContain("2026");
  });
});

describe("empty scope details", () => {
  const navigation = {
    categories: [
      {
        id: "category-a",
        name: "Frontend",
        feeds: [{ feedId: "feed-a", customTitle: null, title: "CSS-Tricks" }],
      },
    ],
    uncategorized: { feeds: [] },
  };

  it("invites a reader with no subscriptions to choose some", () => {
    const scope = getScopeDetails({}, navigation, false);

    expect(scope.emptyReason).toBe("no-subscriptions");
    expect(scope.emptyTitle).toBe("Your reading desk is quiet");
    expect(scope.emptyDescription).toContain("not following anything yet");
  });

  it("tells a reader whose feeds have not fetched yet to wait, not to subscribe", () => {
    // The old copy told this reader to add a feed, which they had already done.
    const scope = getScopeDetails({}, navigation, true);

    expect(scope.emptyReason).toBe("awaiting-items");
    expect(scope.emptyTitle).toBe("Nothing has arrived yet");
    expect(scope.emptyDescription).not.toContain("not following anything");
  });

  it("explains an empty category as a filter, not as a missing subscription", () => {
    const scope = getScopeDetails(
      { categoryId: "category-a" },
      navigation,
      true,
    );

    expect(scope.emptyReason).toBe("filtered");
    expect(scope.isFiltered).toBe(true);
    expect(scope.emptyTitle).toBe("No items in Frontend yet");
  });

  it("names uncategorized as a destination of its own", () => {
    const scope = getScopeDetails({ uncategorized: true }, navigation, true);

    expect(scope.title).toBe("Uncategorized");
    expect(scope.isFiltered).toBe(true);
    expect(scope.emptyReason).toBe("filtered");
  });

  it("treats an empty uncategorized list as nothing to do, not a gap", () => {
    // True for a reader who has filed everything and for one who follows
    // nothing yet, so it does not apologise the way a vanished destination does.
    for (const hasSubscriptions of [true, false]) {
      const scope = getScopeDetails(
        { uncategorized: true },
        navigation,
        hasSubscriptions,
      );

      expect(scope.emptyTitle).toBe("Nothing is waiting to be filed");
      expect(scope.emptyDescription).not.toContain("no longer available");
    }
  });

  it("says a destination is gone when it no longer exists", () => {
    const scope = getScopeDetails({ feedId: "missing" }, navigation, true);

    expect(scope.emptyReason).toBe("filtered");
    expect(scope.emptyDescription).toContain("no longer available");
  });
});
