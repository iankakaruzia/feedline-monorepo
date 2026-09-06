import { describe, expect, it } from "vitest";

import {
  assertDistinctOwners,
  isDefaultUserPreference,
  mergeReadStateValues,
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
        { id: "guest-tech", normalizedName: "tech", position: 0 },
        { id: "guest-news", normalizedName: "news", position: 1 },
        { id: "guest-design", normalizedName: "design", position: 2 },
      ],
      [
        { id: "target-news", normalizedName: "news", position: 0 },
        { id: "target-saved", normalizedName: "saved", position: 1 },
      ],
    );

    expect([...plan.categoryIdMap]).toEqual([
      ["guest-tech", "guest-tech"],
      ["guest-news", "target-news"],
      ["guest-design", "guest-design"],
    ]);
    expect(plan.moves).toEqual([
      { categoryId: "guest-tech", position: 2 },
      { categoryId: "guest-design", position: 3 },
    ]);
    expect(plan.collidingGuestCategoryIds).toEqual(["guest-news"]);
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

  it("merges read state with OR and latest dates", () => {
    const guestReadAt = new Date("2026-09-01T10:00:00Z");
    const targetReadAt = new Date("2026-09-01T09:00:00Z");
    const guestUpdatedAt = new Date("2026-09-01T11:00:00Z");
    const targetUpdatedAt = new Date("2026-09-01T12:00:00Z");

    expect(
      mergeReadStateValues(
        {
          isRead: false,
          readAt: targetReadAt,
          updatedAt: targetUpdatedAt,
        },
        {
          isRead: true,
          readAt: guestReadAt,
          updatedAt: guestUpdatedAt,
        },
      ),
    ).toEqual({
      isRead: true,
      readAt: guestReadAt,
      updatedAt: targetUpdatedAt,
    });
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
