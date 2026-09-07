import { describe, expect, it } from "vitest";

import {
  buildNavigationSnapshot,
  formatCount,
  type NavigationCategory,
  type NavigationFeed,
} from "./navigation-repository";

describe("navigation snapshot", () => {
  it("groups feeds by category and preserves exact aggregate counts", () => {
    const feeds: NavigationFeed[] = [
      {
        subscriptionId: "subscription-a",
        feedId: "feed-a",
        title: "Frontend Weekly",
        customTitle: null,
        iconUrl: null,
        categoryId: "category-a",
        itemCount: 120,
        unreadCount: 101,
      },
      {
        subscriptionId: "subscription-b",
        feedId: "feed-b",
        title: "Unsorted",
        customTitle: null,
        iconUrl: null,
        categoryId: null,
        itemCount: 2,
        unreadCount: 0,
      },
    ];
    const categories: NavigationCategory[] = [
      { id: "category-a", name: "Frontend", position: 0 },
      { id: "category-empty", name: "Empty", position: 1 },
    ];

    expect(buildNavigationSnapshot(categories, feeds, 7)).toEqual({
      categories: [
        {
          id: "category-a",
          name: "Frontend",
          position: 0,
          itemCount: 120,
          unreadCount: 101,
          feeds: [feeds[0]],
        },
        {
          id: "category-empty",
          name: "Empty",
          position: 1,
          itemCount: 0,
          unreadCount: 0,
          feeds: [],
        },
      ],
      uncategorized: {
        itemCount: 2,
        unreadCount: 0,
        feeds: [feeds[1]],
      },
      total: { itemCount: 122, unreadCount: 101 },
      saved: { count: 7 },
    });
  });

  it("carries the saved count independently of any feed or category", () => {
    expect(buildNavigationSnapshot([], [], 0).saved).toEqual({ count: 0 });
    expect(buildNavigationSnapshot([], [], 143).saved).toEqual({ count: 143 });
  });

  it("formats only the visible count while keeping exact values available", () => {
    expect(formatCount(99)).toEqual({ label: "99", accessible: "99" });
    expect(formatCount(100)).toEqual({
      label: "99+",
      accessible: "100",
    });
  });

  it("shows feeds whose category is temporarily hidden in Uncategorized", () => {
    const feed: NavigationFeed = {
      subscriptionId: "subscription-pending",
      feedId: "feed-pending",
      title: "Pending category feed",
      customTitle: null,
      iconUrl: null,
      categoryId: "category-pending",
      itemCount: 4,
      unreadCount: 2,
    };

    expect(buildNavigationSnapshot([], [feed], 0).uncategorized).toEqual({
      itemCount: 4,
      unreadCount: 2,
      feeds: [feed],
    });
  });
});
