import { describe, expect, it, vi } from "vitest";
import {
  isSplitUnavailable,
  LAYOUT_OPTIONS,
  layoutAnnouncement,
  recordLayoutChangeIntent,
  resolveLayout,
  rowVariantFor,
} from "./layout-preference";

describe("resolveLayout", () => {
  it("keeps standard and compact at every width", () => {
    expect(resolveLayout("standard", true)).toBe("standard");
    expect(resolveLayout("standard", false)).toBe("standard");
    expect(resolveLayout("compact", true)).toBe("compact");
    expect(resolveLayout("compact", false)).toBe("compact");
  });

  it("keeps split on a wide viewport", () => {
    expect(resolveLayout("split", true)).toBe("split");
  });

  it("falls back to the focused single column below the split width", () => {
    expect(resolveLayout("split", false)).toBe("standard");
  });
});

describe("rowVariantFor", () => {
  it("uses standard rows only for the standard layout", () => {
    expect(rowVariantFor("standard")).toBe("standard");
  });

  it("reuses compact rows for compact and for the split list pane", () => {
    expect(rowVariantFor("compact")).toBe("compact");
    expect(rowVariantFor("split")).toBe("compact");
  });
});

describe("isSplitUnavailable", () => {
  it("reports the narrow-window fallback without changing the preference", () => {
    expect(isSplitUnavailable("split", false)).toBe(true);
    expect(isSplitUnavailable("split", true)).toBe(false);
    expect(isSplitUnavailable("standard", false)).toBe(false);
  });
});

describe("layoutAnnouncement", () => {
  it("names the selected layout", () => {
    expect(layoutAnnouncement("standard", true)).toBe(
      "Standard layout selected.",
    );
    expect(layoutAnnouncement("compact", false)).toBe(
      "Compact layout selected.",
    );
    expect(layoutAnnouncement("split", true)).toBe("Split layout selected.");
  });

  it("explains the fallback when the window is too narrow for split", () => {
    expect(layoutAnnouncement("split", false)).toContain("too narrow");
  });
});

describe("LAYOUT_OPTIONS", () => {
  it("offers exactly the three supported layouts in reading order", () => {
    expect(LAYOUT_OPTIONS.map((option) => option.value)).toEqual([
      "standard",
      "compact",
      "split",
    ]);
  });
});

describe("recordLayoutChangeIntent", () => {
  it("emits nothing when the preferred layout is unchanged", () => {
    const record = vi.fn();
    recordLayoutChangeIntent("standard", "standard", record);
    expect(record).not.toHaveBeenCalled();
  });

  it("emits one conversion event when the preferred layout changes", () => {
    const record = vi.fn();
    recordLayoutChangeIntent("standard", "compact", record);
    expect(record).toHaveBeenCalledTimes(1);
  });
});
