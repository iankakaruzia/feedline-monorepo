import { describe, expect, it } from "vitest";
import { getFeedItemLink, getScopeDetails } from "../lib/feed-items";

const navigation = {
  categories: [
    {
      id: "00000000-0000-4000-8000-000000000001",
      name: "Reading",
      feeds: [
        {
          feedId: "00000000-0000-4000-8000-000000000002",
          title: "Frontend Weekly",
          customTitle: "Design Desk",
        },
      ],
    },
  ],
  uncategorized: { feeds: [] },
};

describe("feed item scope presentation", () => {
  it("names a known category and explains an empty result", () => {
    expect(
      getScopeDetails(
        { categoryId: "00000000-0000-4000-8000-000000000001" },
        navigation,
      ),
    ).toMatchObject({
      title: "Reading",
      emptyTitle: "No items in Reading yet",
      isFiltered: true,
    });
  });

  it("explains when a bookmarked destination no longer exists", () => {
    expect(
      getScopeDetails(
        { feedId: "00000000-0000-4000-8000-000000000099" },
        navigation,
      ),
    ).toMatchObject({
      title: "This feed",
      emptyDescription:
        "This feed is no longer available. Choose another destination.",
    });
  });
});

describe("feed item destinations", () => {
  it("uses the internal reader for items with full content", () => {
    expect(
      getFeedItemLink({
        id: "item-1",
        hasContent: true,
        itemUrl: "https://example.test/article",
      }),
    ).toEqual({
      type: "internal",
      to: "/dashboard/articles/$itemId",
      itemId: "item-1",
    });
  });

  it("keeps excerpt-only items on their external source URL", () => {
    expect(
      getFeedItemLink({
        id: "item-2",
        hasContent: false,
        itemUrl: "https://example.test/article",
      }),
    ).toEqual({ type: "external", href: "https://example.test/article" });
  });
});
