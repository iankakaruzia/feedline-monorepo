import { describe, expect, it } from "vitest";

import {
  applyCategoryOrder,
  applyPreferencePatch,
  categoryValidationMessage,
  clearCategoryError,
  insertCategoryOptimistically,
  isExternalPreferenceUpdate,
  isPreferenceConflict,
  preferenceStatusMessage,
  removeCategoryOptimistically,
  renameCategoryOptimistically,
  restoreCategoryOptimistically,
} from "./preferences";

const snapshot = {
  layout: "standard" as const,
  refreshInterval: 1800 as const,
  timezone: "UTC",
  revision: 2,
  onboardingCompletedAt: null,
  categories: [
    { id: "a", name: "A", position: 0 },
    { id: "b", name: "B", position: 1 },
  ],
};

describe("preference client state", () => {
  it("reconciles only successful updates from another tab", () => {
    expect(
      isExternalPreferenceUpdate(
        { type: "preferences-updated", sourceId: "other-tab" },
        "this-tab",
      ),
    ).toBe(true);
    expect(
      isExternalPreferenceUpdate(
        { type: "preferences-updated", sourceId: "this-tab" },
        "this-tab",
      ),
    ).toBe(false);
    expect(isExternalPreferenceUpdate({ type: "other" }, "this-tab")).toBe(
      false,
    );
  });
  it("recognizes a stale-revision rejection so the client reconciles instead of retrying", () => {
    expect(isPreferenceConflict({ data: { code: "CONFLICT" } })).toBe(true);
    expect(isPreferenceConflict({ data: { code: "BAD_REQUEST" } })).toBe(false);
    expect(isPreferenceConflict(new Error("offline"))).toBe(false);
    expect(isPreferenceConflict(null)).toBe(false);
  });

  it("applies an optimistic scalar patch without mutating the source", () => {
    const next = applyPreferencePatch(snapshot, {
      layout: "split",
      revision: snapshot.revision,
    });

    expect(next).toEqual({ ...snapshot, layout: "split" });
    expect(snapshot.layout).toBe("standard");
  });

  it("describes each mutation outcome for an accessible live region", () => {
    expect(preferenceStatusMessage("saving")).toBe("Saving preferences");
    expect(preferenceStatusMessage("saved")).toBe("Preferences saved");
    expect(preferenceStatusMessage("rolledBack")).toBe(
      "Preferences could not be saved. Previous values were restored.",
    );
    expect(preferenceStatusMessage("conflict")).toBe(
      "Preferences changed in another tab or device. The latest values are shown.",
    );
    expect(preferenceStatusMessage("validation")).toBe(
      "Category name is not valid.",
    );
    expect(preferenceStatusMessage("deleteScheduled")).toBe(
      "Category deletion scheduled. You can undo this change.",
    );
    expect(preferenceStatusMessage("undoRestored")).toBe("Category restored.");
  });

  it("selects a user-readable category validation message", () => {
    expect(
      categoryValidationMessage({
        message: "A category with that name already exists",
      }),
    ).toBe("A category with that name already exists");
    expect(categoryValidationMessage({ message: "BAD_REQUEST" })).toBe(
      "Category name is not valid.",
    );
    expect(categoryValidationMessage(new Error("database details"))).toBe(
      "Category name is not valid.",
    );
  });

  it("clears only the requested category error", () => {
    expect(
      clearCategoryError(
        { create: "Create failed", a: "Rename failed" },
        "create",
      ),
    ).toEqual({ a: "Rename failed" });
  });

  it("optimistically removes and restores a category in its original position", () => {
    const removed = removeCategoryOptimistically(snapshot, "a");
    expect(removed.categories).toEqual([{ id: "b", name: "B", position: 0 }]);

    expect(
      restoreCategoryOptimistically(removed, {
        id: "a",
        name: "A",
        position: 0,
      }).categories,
    ).toEqual(snapshot.categories);
  });

  it("appends an optimistic category without mutating the source", () => {
    const next = insertCategoryOptimistically(snapshot, { id: "c", name: "C" });

    expect(next.categories).toEqual([
      { id: "a", name: "A", position: 0 },
      { id: "b", name: "B", position: 1 },
      { id: "c", name: "C", position: 2 },
    ]);
    expect(snapshot.categories).toEqual([
      { id: "a", name: "A", position: 0 },
      { id: "b", name: "B", position: 1 },
    ]);
  });

  it("renames a category while preserving its position", () => {
    const next = renameCategoryOptimistically(snapshot, "b", "Renamed");

    expect(next.categories).toEqual([
      { id: "a", name: "A", position: 0 },
      { id: "b", name: "Renamed", position: 1 },
    ]);
    expect(snapshot.categories[1]).toEqual({ id: "b", name: "B", position: 1 });
  });

  it.each([
    ["after", "z", "a"],
    ["before", "a", "z"],
  ])(
    "restores a category before its equal-position successor when its ID sorts %s",
    (_, restoredId, successorId) => {
      const removed = removeCategoryOptimistically(
        {
          ...snapshot,
          categories: [
            { id: restoredId, name: "Restored", position: 0 },
            { id: successorId, name: "Successor", position: 1 },
          ],
        },
        restoredId,
      );
      const restored = restoreCategoryOptimistically(removed, {
        id: restoredId,
        name: "Restored",
        position: 0,
      });

      expect(restored.categories.map((category) => category.id)).toEqual([
        restoredId,
        successorId,
      ]);
    },
  );

  it.each([
    ["duplicate", ["a", "a"]],
    ["incomplete", ["a"]],
    ["unknown", ["a", "unknown"]],
  ])(
    "rejects %s category IDs while applying an active order",
    (_, orderedIds) => {
      expect(() => applyCategoryOrder(snapshot, orderedIds)).toThrow(
        "Category order must contain each active category exactly once",
      );
      expect(snapshot.categories).toEqual([
        { id: "a", name: "A", position: 0 },
        { id: "b", name: "B", position: 1 },
      ]);
    },
  );
});
