import { describe, expect, it } from "vitest";

import { optimisticallyAssignCategory } from "./subscriptions";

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
