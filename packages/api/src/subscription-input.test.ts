import { describe, expect, it } from "vitest";

import {
  removeSubscriptionInputSchema,
  updateSubscriptionInputSchema,
} from "./subscriptions";

describe("subscription inputs", () => {
  it("trims custom titles and accepts uncategorized subscriptions", () => {
    expect(
      updateSubscriptionInputSchema.parse({
        subscriptionId: "00000000-0000-4000-8000-000000000001",
        customTitle: "  My feed  ",
        categoryId: null,
      }),
    ).toEqual({
      subscriptionId: "00000000-0000-4000-8000-000000000001",
      customTitle: "My feed",
      categoryId: null,
    });
  });

  it("requires a valid subscription id for removal", () => {
    expect(
      removeSubscriptionInputSchema.safeParse({
        subscriptionId: "not-a-uuid",
      }).success,
    ).toBe(false);
  });

  it("stores a blank custom title as no override", () => {
    expect(
      updateSubscriptionInputSchema.parse({
        subscriptionId: "00000000-0000-4000-8000-000000000001",
        customTitle: "   ",
        categoryId: null,
      }).customTitle,
    ).toBeNull();
  });

  it("allows a title-only update without a stale category", () => {
    expect(
      updateSubscriptionInputSchema.parse({
        subscriptionId: "00000000-0000-4000-8000-000000000001",
        customTitle: "New title",
      }),
    ).toEqual({
      subscriptionId: "00000000-0000-4000-8000-000000000001",
      customTitle: "New title",
    });
  });
});
