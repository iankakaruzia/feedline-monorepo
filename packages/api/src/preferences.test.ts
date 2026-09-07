import { describe, expect, it } from "vitest";

import {
  assertCompleteCategoryOrder,
  buildPreferenceSnapshot,
  categoryIdMutationSchema,
  categoryRevisionSchema,
  createCategorySchema,
  DEFAULT_PREFERENCES,
  normalizeCategoryName,
  preferencePatchSchema,
  renameCategorySchema,
  reorderCategoriesSchema,
} from "./preferences";

describe("preferences", () => {
  it("builds a default snapshot without persisted rows", () => {
    expect(buildPreferenceSnapshot(null, [])).toEqual({
      ...DEFAULT_PREFERENCES,
      revision: 0,
      onboardingCompletedAt: null,
      categories: [],
    });
  });

  it("rejects a category order that omits or duplicates an owner category", () => {
    expect(() =>
      assertCompleteCategoryOrder(
        [
          { id: "category-a", name: "A", position: 0 },
          { id: "category-b", name: "B", position: 1 },
        ],
        ["category-a", "category-a"],
      ),
    ).toThrow("Category order must contain each category exactly once");
  });

  it("requires at least one supported preference field in a patch", () => {
    expect(() =>
      preferencePatchSchema.parse({
        revision: 0,
      }),
    ).toThrow();

    expect(
      preferencePatchSchema.parse({
        revision: 4,
        layout: "compact",
      }),
    ).toEqual({ revision: 4, layout: "compact" });
  });

  it("falls back when persisted scalar values are no longer supported", () => {
    expect(
      buildPreferenceSnapshot(
        {
          layout: "legacy",
          refreshInterval: 999,
          timezone: "Not/AZone",
          revision: 7,
          onboardingCompletedAt: null,
        },
        [],
      ),
    ).toMatchObject({
      layout: "standard",
      refreshInterval: 1800,
      timezone: "UTC",
      revision: 7,
    });
  });

  it("rejects unknown timezone values", () => {
    expect(() =>
      preferencePatchSchema.parse({ revision: 0, timezone: "Not/AZone" }),
    ).toThrow("Unknown time zone");
  });

  it("normalizes category names for display and case-insensitive uniqueness", () => {
    expect(normalizeCategoryName("  Work  Inbox ")).toEqual({
      name: "Work  Inbox",
      normalizedName: "work  inbox",
    });
  });

  it("rejects blank and overlong category names", () => {
    expect(() =>
      createCategorySchema.parse({ revision: 0, name: "   " }),
    ).toThrow();
    expect(() =>
      createCategorySchema.parse({ revision: 0, name: "a".repeat(81) }),
    ).toThrow();
    expect(
      createCategorySchema.parse({ revision: 0, name: "Work Inbox" }),
    ).toEqual({
      revision: 0,
      name: "Work Inbox",
    });
  });

  it("requires nonnegative revisions and valid category mutation fields", () => {
    const categoryId = "00000000-0000-4000-8000-000000000001";

    expect(() => categoryRevisionSchema.parse({})).toThrow();
    expect(() => categoryRevisionSchema.parse({ revision: -1 })).toThrow();
    expect(() =>
      categoryIdMutationSchema.parse({ revision: 0, categoryId: "a" }),
    ).toThrow();
    expect(() =>
      renameCategorySchema.parse({ revision: 0, categoryId, name: "" }),
    ).toThrow();
    expect(() =>
      reorderCategoriesSchema.parse({ revision: 0, orderedCategoryIds: ["a"] }),
    ).toThrow();
    expect(
      renameCategorySchema.parse({ revision: 3, categoryId, name: "Renamed" }),
    ).toEqual({
      revision: 3,
      categoryId,
      name: "Renamed",
    });
  });
});
