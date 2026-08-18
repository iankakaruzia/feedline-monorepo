import { describe, expect, it } from "vitest";

import { applyPreferencePatch, preferenceStatusMessage } from "./preferences";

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
});
