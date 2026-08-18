import { describe, expect, it } from "vitest";

import {
  assertCompleteCategoryOrder,
  buildPreferenceSnapshot,
  DEFAULT_PREFERENCES,
  preferencePatchSchema,
} from "./preferences";

describe("preferences", () => {
  it("builds a default snapshot without persisted rows", () => {
    expect(buildPreferenceSnapshot(null, [])).toEqual({
      ...DEFAULT_PREFERENCES,
      revision: 0,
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
        },
        [],
      ),
    ).toMatchObject({
      layout: "comfortable",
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
});
