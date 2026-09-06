import { describe, expect, it } from "vitest";

import {
  chunkEntries,
  entryKey,
  groupSelectionState,
  importProgressMessage,
  initialSelection,
  type OpmlPreviewGroup,
  selectedEntries,
  summarizeOutcomes,
  toggleEntry,
  toggleGroup,
} from "./opml-import";

const groups: OpmlPreviewGroup[] = [
  {
    categoryName: "Frontend",
    entries: [
      {
        title: "Fresh",
        feedUrl: "https://fresh.example/feed",
        canonicalUrl: "https://fresh.example/feed",
        siteUrl: null,
        categoryName: "Frontend",
        status: "new",
      },
      {
        title: "Known",
        feedUrl: "https://known.example/feed",
        canonicalUrl: "https://known.example/feed",
        siteUrl: null,
        categoryName: "Frontend",
        status: "already-subscribed",
      },
    ],
  },
  {
    categoryName: null,
    entries: [
      {
        title: "Repeat",
        feedUrl: "https://fresh.example/feed",
        canonicalUrl: "https://fresh.example/feed",
        siteUrl: null,
        categoryName: null,
        status: "duplicate-in-file",
      },
    ],
  },
];

describe("initialSelection", () => {
  it("pre-selects only the entries that are new to this account", () => {
    expect([...initialSelection(groups)]).toEqual([entryKey(0, 0)]);
  });
});

describe("toggleEntry", () => {
  it("adds an unselected entry and removes a selected one", () => {
    const first = toggleEntry(initialSelection(groups), entryKey(0, 1));
    expect(first.has(entryKey(0, 1))).toBe(true);

    expect(toggleEntry(first, entryKey(0, 1)).has(entryKey(0, 1))).toBe(false);
  });

  it("does not mutate the selection it was given", () => {
    const selection = initialSelection(groups);
    toggleEntry(selection, entryKey(0, 1));
    expect(selection.has(entryKey(0, 1))).toBe(false);
  });
});

describe("toggleGroup", () => {
  it("selects every entry in a partly selected category", () => {
    const selection = toggleGroup(initialSelection(groups), groups, 0);
    expect(groupSelectionState(selection, groups, 0)).toBe("all");
  });

  it("clears a fully selected category", () => {
    const all = toggleGroup(initialSelection(groups), groups, 0);
    expect(groupSelectionState(toggleGroup(all, groups, 0), groups, 0)).toBe(
      "none",
    );
  });
});

describe("groupSelectionState", () => {
  it("reports a partly selected category as some", () => {
    expect(groupSelectionState(initialSelection(groups), groups, 0)).toBe(
      "some",
    );
  });

  it("reports an untouched category as none", () => {
    expect(groupSelectionState(initialSelection(groups), groups, 1)).toBe(
      "none",
    );
  });
});

describe("selectedEntries", () => {
  it("returns the selected rows with the category they will be filed under", () => {
    const selection = toggleEntry(initialSelection(groups), entryKey(1, 0));

    expect(selectedEntries(selection, groups)).toEqual([
      { feedUrl: "https://fresh.example/feed", categoryName: "Frontend" },
      { feedUrl: "https://fresh.example/feed", categoryName: null },
    ]);
  });
});

describe("chunkEntries", () => {
  it("splits entries into batches of the requested size", () => {
    expect(chunkEntries([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("returns nothing for an empty list", () => {
    expect(chunkEntries([], 4)).toEqual([]);
  });
});

describe("summarizeOutcomes", () => {
  it("sorts outcomes into added, skipped, and failed", () => {
    expect(
      summarizeOutcomes([
        {
          feedUrl: "https://a.example",
          status: "added",
          title: "A",
          feedId: "1",
        },
        { feedUrl: "https://b.example", status: "duplicate" },
        {
          feedUrl: "https://c.example",
          status: "failed",
          code: "not_found",
          message: "The feed URL could not be found.",
        },
        { feedUrl: "https://d.example", status: "rate-limited" },
      ]),
    ).toEqual({
      added: [{ feedUrl: "https://a.example", title: "A" }],
      duplicates: ["https://b.example"],
      failed: [
        {
          feedUrl: "https://c.example",
          message: "The feed URL could not be found.",
        },
        {
          feedUrl: "https://d.example",
          message: "The feed service was busy. Try this feed again later.",
        },
      ],
    });
  });
});

describe("importProgressMessage", () => {
  it("announces progress while importing", () => {
    expect(importProgressMessage(8, 19)).toBe("Imported 8 of 19 feeds");
  });

  it("announces the result when every feed is done", () => {
    expect(importProgressMessage(19, 19)).toBe("Finished importing 19 feeds");
  });
});
