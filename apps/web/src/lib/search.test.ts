import { describe, expect, it } from "vitest";

import {
  datePresetLabel,
  describeActiveFilters,
  resolveDateRange,
  toCalendarDate,
} from "./search-filters";
import {
  HIGHLIGHT_START,
  HIGHLIGHT_STOP,
  splitHighlight,
  stripHighlight,
} from "./search-highlight";
import { shouldFocusSearch } from "./search-hotkey";

const mark = (text: string) => `${HIGHLIGHT_START}${text}${HIGHLIGHT_STOP}`;

describe("splitHighlight", () => {
  it("separates matched terms from the text around them", () => {
    expect(splitHighlight(`Tuning ${mark("Postgres")} indexes`)).toEqual([
      { text: "Tuning ", match: false },
      { text: "Postgres", match: true },
      { text: " indexes", match: false },
    ]);
  });

  it("handles several matches, including at both ends", () => {
    expect(splitHighlight(`${mark("Rust")} and ${mark("Go")}`)).toEqual([
      { text: "Rust", match: true },
      { text: " and ", match: false },
      { text: "Go", match: true },
    ]);
  });

  it("returns one plain segment when nothing matched", () => {
    expect(splitHighlight("Nothing marked here")).toEqual([
      { text: "Nothing marked here", match: false },
    ]);
  });

  it("returns nothing for empty text", () => {
    expect(splitHighlight("")).toEqual([]);
  });

  it("treats an unbalanced delimiter as ordinary text", () => {
    expect(splitHighlight(`Truncated ${HIGHLIGHT_START}fragment`)).toEqual([
      { text: `Truncated ${HIGHLIGHT_START}fragment`, match: false },
    ]);
    expect(splitHighlight(`${HIGHLIGHT_STOP}stray`)).toEqual([
      { text: `${HIGHLIGHT_STOP}stray`, match: false },
    ]);
  });

  it("ignores an empty match rather than emitting a blank segment", () => {
    expect(splitHighlight(`a${mark("")}b`)).toEqual([
      { text: "a", match: false },
      { text: "b", match: false },
    ]);
  });
});

describe("stripHighlight", () => {
  it("recovers the readable text", () => {
    expect(stripHighlight(`Tuning ${mark("Postgres")} indexes`)).toBe(
      "Tuning Postgres indexes",
    );
  });
});

describe("shouldFocusSearch", () => {
  const base = {
    key: "/",
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    target: null,
  };

  it("claims a bare slash", () => {
    expect(shouldFocusSearch(base)).toBe(true);
  });

  it("ignores any other key", () => {
    expect(shouldFocusSearch({ ...base, key: "k" })).toBe(false);
  });

  it("ignores a slash held with a modifier", () => {
    expect(shouldFocusSearch({ ...base, metaKey: true })).toBe(false);
    expect(shouldFocusSearch({ ...base, ctrlKey: true })).toBe(false);
    expect(shouldFocusSearch({ ...base, altKey: true })).toBe(false);
  });

  it("ignores a slash produced while composing with an IME", () => {
    expect(shouldFocusSearch({ ...base, isComposing: true })).toBe(false);
  });

  it("leaves a slash alone while the reader is typing in a field", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
      expect(shouldFocusSearch({ ...base, target: { tagName } })).toBe(false);
    }
    expect(
      shouldFocusSearch({
        ...base,
        target: { tagName: "DIV", isContentEditable: true },
      }),
    ).toBe(false);
  });

  it("claims a slash pressed over ordinary content", () => {
    expect(shouldFocusSearch({ ...base, target: { tagName: "DIV" } })).toBe(
      true,
    );
  });
});

describe("resolveDateRange", () => {
  const now = new Date("2026-09-03T12:00:00");

  it("returns no bounds without a preset or custom range", () => {
    expect(resolveDateRange({}, now)).toEqual({});
  });

  it("resolves each preset to an inclusive span of calendar days", () => {
    expect(resolveDateRange({ date: "today" }, now)).toEqual({
      from: "2026-09-03",
      to: "2026-09-03",
    });
    expect(resolveDateRange({ date: "7d" }, now)).toEqual({
      from: "2026-08-28",
      to: "2026-09-03",
    });
    expect(resolveDateRange({ date: "30d" }, now)).toEqual({
      from: "2026-08-05",
      to: "2026-09-03",
    });
  });

  it("passes a custom range through untouched", () => {
    expect(
      resolveDateRange({ from: "2026-01-01", to: "2026-02-01" }, now),
    ).toEqual({ from: "2026-01-01", to: "2026-02-01" });
  });

  it("supports an open-ended custom range", () => {
    expect(resolveDateRange({ from: "2026-01-01" }, now)).toEqual({
      from: "2026-01-01",
    });
    expect(resolveDateRange({ to: "2026-01-01" }, now)).toEqual({
      to: "2026-01-01",
    });
  });

  it("ignores a preset the app no longer offers", () => {
    expect(resolveDateRange({ date: "retired" as never }, now)).toEqual({});
  });
});

describe("toCalendarDate", () => {
  it("pads month and day", () => {
    expect(toCalendarDate(new Date("2026-01-05T12:00:00"))).toBe("2026-01-05");
  });
});

describe("datePresetLabel", () => {
  it("names the preset, the custom range, or no filter at all", () => {
    expect(datePresetLabel({ date: "7d" })).toBe("Past 7 days");
    expect(datePresetLabel({ from: "2026-01-01", to: "2026-02-01" })).toBe(
      "2026-01-01 to 2026-02-01",
    );
    expect(datePresetLabel({ from: "2026-01-01" })).toBe("From 2026-01-01");
    expect(datePresetLabel({ to: "2026-02-01" })).toBe("Until 2026-02-01");
    expect(datePresetLabel({})).toBe("Any time");
  });
});

describe("describeActiveFilters", () => {
  const sources = {
    feeds: [
      { feedId: "feed-1", title: "Planet Postgres", customTitle: null },
      { feedId: "feed-2", title: "Crunchy Data", customTitle: "Crunchy" },
    ],
    categories: [{ id: "cat-1", name: "Backend" }],
  };

  it("reports nothing when no filter is applied", () => {
    expect(describeActiveFilters({}, sources)).toEqual([]);
  });

  it("prefers a reader's custom feed title", () => {
    expect(describeActiveFilters({ feed: "feed-2" }, sources)).toEqual([
      { key: "feed", label: "Crunchy" },
    ]);
  });

  it("names a category and a date range together", () => {
    expect(
      describeActiveFilters({ category: "cat-1", date: "30d" }, sources),
    ).toEqual([
      { key: "category", label: "Backend" },
      { key: "date", label: "Past 30 days" },
    ]);
  });

  it("stays legible when a filtered feed or category has been removed", () => {
    expect(describeActiveFilters({ feed: "gone" }, sources)).toEqual([
      { key: "feed", label: "Unknown feed" },
    ]);
    expect(describeActiveFilters({ category: "gone" }, sources)).toEqual([
      { key: "category", label: "Unknown category" },
    ]);
  });
});
