import { describe, expect, it } from "vitest";

import {
  assertDistinctOwners,
  isDefaultUserPreference,
  mergeSubscriptionValues,
  planCategoryTransfer,
} from "./guest-account-transfer";

describe("guest account transfer helpers", () => {
  it("rejects a transfer between the same owner", () => {
    expect(() =>
      assertDistinctOwners({
        guestOwnerId: "owner-a",
        targetOwnerId: "owner-a",
      }),
    ).toThrow("Guest and target owners must be different");
  });

  it("maps normalized category collisions and appends guest-only categories", () => {
    const plan = planCategoryTransfer(
      [
        {
          id: "guest-tech",
          normalizedName: "tech",
          position: 0,
          pendingDeleteAt: null,
        },
        {
          id: "guest-news",
          normalizedName: "news",
          position: 1,
          pendingDeleteAt: null,
        },
        {
          id: "guest-design",
          normalizedName: "design",
          position: 2,
          pendingDeleteAt: null,
        },
      ],
      [
        {
          id: "target-news",
          normalizedName: "news",
          position: 0,
          pendingDeleteAt: null,
        },
        {
          id: "target-saved",
          normalizedName: "saved",
          position: 1,
          pendingDeleteAt: null,
        },
      ],
    );

    expect([...plan.categoryIdMap]).toEqual([
      ["guest-tech", "guest-tech"],
      ["guest-news", "target-news"],
      ["guest-design", "guest-design"],
    ]);
    expect(plan.moves).toEqual([
      { categoryId: "guest-tech", pendingDeleteAt: null, position: 2 },
      { categoryId: "guest-design", pendingDeleteAt: null, position: 3 },
    ]);
    expect(plan.collidingGuestCategoryIds).toEqual(["guest-news"]);
  });

  it("moves active guest categories instead of mapping them into pending target categories", () => {
    const pendingAt = new Date("2026-09-06T12:00:00Z");
    const plan = planCategoryTransfer(
      [
        {
          id: "guest-active",
          normalizedName: "news",
          position: 0,
          pendingDeleteAt: null,
        },
        {
          id: "guest-pending",
          normalizedName: "later",
          position: 1,
          pendingDeleteAt: pendingAt,
        },
      ],
      [
        {
          id: "target-active",
          normalizedName: "saved",
          position: 0,
          pendingDeleteAt: null,
        },
        {
          id: "target-pending",
          normalizedName: "news",
          position: 1,
          pendingDeleteAt: pendingAt,
        },
      ],
    );

    expect(plan.categoryIdMap.get("guest-active")).toBe("guest-active");
    expect(plan.replacedPendingTargetCategoryIds).toEqual(["target-pending"]);
    expect(plan.moves).toEqual([
      {
        categoryId: "guest-active",
        pendingDeleteAt: null,
        position: 2,
      },
      {
        categoryId: "guest-pending",
        pendingDeleteAt: pendingAt,
        position: 3,
      },
    ]);
    expect(plan.orderedActiveCategoryIds).toEqual([
      "target-active",
      "guest-active",
    ]);
  });

  it("gives non-null guest subscription metadata precedence", () => {
    expect(
      mergeSubscriptionValues(
        {
          categoryId: "target-category",
          customTitle: "Target title",
          refreshInterval: 3600,
        },
        {
          categoryId: "guest-category",
          customTitle: "Guest title",
          refreshInterval: 900,
        },
      ),
    ).toEqual({
      categoryId: "guest-category",
      customTitle: "Guest title",
      refreshInterval: 900,
    });
  });

  it("preserves target subscription values when guest values are less specific", () => {
    expect(
      mergeSubscriptionValues(
        {
          categoryId: "target-category",
          customTitle: "Target title",
          refreshInterval: 900,
        },
        {
          categoryId: null,
          customTitle: null,
          refreshInterval: 0,
        },
      ),
    ).toEqual({
      categoryId: "target-category",
      customTitle: "Target title",
      refreshInterval: 900,
    });
  });

  it("uses an automatic guest interval when the target is manual", () => {
    expect(
      mergeSubscriptionValues(
        { categoryId: null, customTitle: null, refreshInterval: 0 },
        { categoryId: null, customTitle: null, refreshInterval: 1800 },
      ).refreshInterval,
    ).toBe(1800);
  });

  it("recognizes only fully default persisted preferences", () => {
    expect(
      isDefaultUserPreference({
        layout: "standard",
        refreshInterval: 1800,
        timezone: "UTC",
        revision: 0,
      }),
    ).toBe(true);
    expect(
      isDefaultUserPreference({
        layout: "compact",
        refreshInterval: 1800,
        timezone: "UTC",
        revision: 0,
      }),
    ).toBe(false);
    expect(
      isDefaultUserPreference({
        layout: "standard",
        refreshInterval: 1800,
        timezone: "UTC",
        revision: 1,
      }),
    ).toBe(false);
  });
});
