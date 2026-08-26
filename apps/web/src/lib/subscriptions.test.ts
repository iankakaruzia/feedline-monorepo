import { describe, expect, it } from "vitest";

import {
  optimisticallyAssignCategory,
  optimisticallyRemoveSubscription,
  optimisticallyUpdateSubscription,
} from "./subscriptions";

const subscriptions = [
  {
    id: "subscription-1",
    categoryId: "category-1",
    customTitle: "Original title",
  },
  {
    id: "subscription-2",
    categoryId: null,
    customTitle: null,
  },
];

describe("subscription optimistic updates", () => {
  it("updates a subscription title and category without changing other rows", () => {
    expect(
      optimisticallyUpdateSubscription(
        subscriptions,
        "subscription-1",
        "Renamed title",
        null,
      ),
    ).toEqual([
      {
        id: "subscription-1",
        categoryId: null,
        customTitle: "Renamed title",
      },
      subscriptions[1],
    ]);
  });

  it("updates only the title when no category change is requested", () => {
    expect(
      optimisticallyUpdateSubscription(
        subscriptions,
        "subscription-1",
        "Renamed title",
      ),
    ).toEqual([
      { ...subscriptions[0], customTitle: "Renamed title" },
      subscriptions[1],
    ]);
  });

  it("removes only the requested subscription", () => {
    expect(
      optimisticallyRemoveSubscription(subscriptions, "subscription-1"),
    ).toEqual([subscriptions[1]]);
  });

  it("assigns a category while retaining the custom title", () => {
    expect(
      optimisticallyAssignCategory(
        subscriptions,
        "subscription-2",
        "category-2",
      ),
    ).toEqual([
      subscriptions[0],
      { ...subscriptions[1], categoryId: "category-2" },
    ]);
  });
});

describe("subscription cache updates", () => {
  it("changes only the selected subscription category", () => {
    const subscriptions = [
      { id: "subscription-a", categoryId: "category-a", title: "A" },
      { id: "subscription-b", categoryId: null, title: "B" },
    ];

    expect(
      optimisticallyAssignCategory(
        subscriptions,
        "subscription-b",
        "category-b",
      ),
    ).toEqual([
      subscriptions[0],
      { id: "subscription-b", categoryId: "category-b", title: "B" },
    ]);
  });
});
