import { describe, expect, it } from "vitest";

import {
  applyCategoryOrder,
  applyPreferencePatch,
  insertCategoryOptimistically,
  preferenceStatusMessage,
  removeCategoryOptimistically,
  renameCategoryOptimistically,
  restoreCategoryOptimistically,
} from "./preferences";

const snapshot = {
  layout: "comfortable" as const,
  refreshInterval: 1800 as const,
  timezone: "UTC",
  revision: 2,
  categories: [
    { id: "a", name: "A", position: 0 },
    { id: "b", name: "B", position: 1 },
  ],
};

describe("preference client state", () => {
  it("applies an optimistic scalar patch without mutating the source", () => {
    const next = applyPreferencePatch(snapshot, {
      layout: "split",
      revision: snapshot.revision,
    });

    expect(next).toEqual({ ...snapshot, layout: "split" });
    expect(snapshot.layout).toBe("comfortable");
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

  it("removes and restores a category at its prior position immutably", () => {
    const removed = removeCategoryOptimistically(snapshot, "a");
    const restored = restoreCategoryOptimistically(removed, {
      id: "a",
      name: "A",
      position: 0,
    });

    expect(removed.categories).toEqual([{ id: "b", name: "B", position: 0 }]);
    expect(restored.categories).toEqual(snapshot.categories);
    expect(snapshot.categories).toEqual([
      { id: "a", name: "A", position: 0 },
      { id: "b", name: "B", position: 1 },
    ]);
  });

  it("rejects unknown category IDs while applying an active order", () => {
    expect(() => applyCategoryOrder(snapshot, ["a", "unknown"])).toThrow(
      "Unknown category",
    );
    expect(snapshot.categories).toEqual([
      { id: "a", name: "A", position: 0 },
      { id: "b", name: "B", position: 1 },
    ]);
  });
});
