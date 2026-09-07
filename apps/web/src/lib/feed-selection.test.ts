import { describe, expect, it } from "vitest";

import {
  chunkEntries,
  entryKey,
  groupKeys,
  groupSelectionState,
  toggleEntry,
  toggleGroup,
} from "./feed-selection";

const groups = [
  { entries: [{}, {}, {}] },
  { entries: [{}] },
  { entries: [] as unknown[] },
];

describe("feed selection", () => {
  it("identifies a row by its position, not its contents", () => {
    expect(entryKey(0, 2)).toBe("0:2");
    expect(groupKeys(groups, 0)).toEqual(["0:0", "0:1", "0:2"]);
    expect(groupKeys(groups, 9)).toEqual([]);
  });

  it("toggles a single row on and off", () => {
    const selected = toggleEntry(new Set(), "0:1");
    expect([...selected]).toEqual(["0:1"]);
    expect([...toggleEntry(selected, "0:1")]).toEqual([]);
  });

  it("reports a group as none, some, or all", () => {
    expect(groupSelectionState(new Set(), groups, 0)).toBe("none");
    expect(groupSelectionState(new Set(["0:0"]), groups, 0)).toBe("some");
    expect(groupSelectionState(new Set(["0:0", "0:1", "0:2"]), groups, 0)).toBe(
      "all",
    );
  });

  it("treats an empty group as none rather than all", () => {
    expect(groupSelectionState(new Set(), groups, 2)).toBe("none");
  });

  it("selects a whole group unless it is already complete, then clears it", () => {
    const partial = new Set(["0:1"]);
    expect([...toggleGroup(partial, groups, 0)].sort()).toEqual([
      "0:0",
      "0:1",
      "0:2",
    ]);

    const full = new Set(["0:0", "0:1", "0:2"]);
    expect([...toggleGroup(full, groups, 0)]).toEqual([]);
  });

  it("leaves other groups alone when toggling one", () => {
    const selection = new Set(["1:0"]);
    const next = toggleGroup(selection, groups, 0);
    expect(next.has("1:0")).toBe(true);
  });

  it("does not mutate the selection it was given", () => {
    const selection = new Set(["0:0"]);
    toggleEntry(selection, "0:1");
    toggleGroup(selection, groups, 0);
    expect([...selection]).toEqual(["0:0"]);
  });

  it("splits entries into chunks, keeping a short final chunk", () => {
    expect(chunkEntries([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunkEntries([], 4)).toEqual([]);
  });
});
