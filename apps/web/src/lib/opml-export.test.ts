import { describe, expect, it } from "vitest";

import { exportedFileMessage } from "./opml-export";

describe("exportedFileMessage", () => {
  it("names the file, the feeds, and the categories", () => {
    expect(
      exportedFileMessage({
        filename: "feedline-subscriptions-2026-09-07.opml",
        feedCount: 25,
        categoryCount: 5,
      }),
    ).toBe(
      "Download started for feedline-subscriptions-2026-09-07.opml with 25 feeds across 5 categories.",
    );
  });

  it("reads naturally for a single feed in a single category", () => {
    expect(
      exportedFileMessage({
        filename: "one.opml",
        feedCount: 1,
        categoryCount: 1,
      }),
    ).toBe("Download started for one.opml with 1 feed across 1 category.");
  });

  it("says nothing about categories when no feed is filed under one", () => {
    expect(
      exportedFileMessage({
        filename: "loose.opml",
        feedCount: 3,
        categoryCount: 0,
      }),
    ).toBe("Download started for loose.opml with 3 feeds.");
  });
});
