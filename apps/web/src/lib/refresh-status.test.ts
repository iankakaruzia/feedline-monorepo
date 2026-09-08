import { describe, expect, it } from "vitest";

import {
  feedFailureReason,
  feedRefreshMessage,
  newItemsLabel,
  refreshProgressLabel,
  refreshSummaryMessage,
} from "./refresh-status";

const feedId = "feed-1";

describe("refresh progress", () => {
  it("counts feeds against the total the reader asked for", () => {
    expect(refreshProgressLabel({ completed: 8, total: 19 })).toBe(
      "Checked 8 of 19 feeds",
    );
  });

  it("does not pluralize a single feed", () => {
    expect(refreshProgressLabel({ completed: 0, total: 1 })).toBe(
      "Checked 0 of 1 feed",
    );
  });
});

describe("refresh summary", () => {
  it("leads with what arrived", () => {
    expect(
      refreshSummaryMessage([
        { feedId: "a", outcome: "updated", newItemCount: 5 },
        { feedId: "b", outcome: "updated", newItemCount: 2 },
        { feedId: "c", outcome: "unchanged" },
      ]),
    ).toBe("Checked 3 feeds. 7 new articles.");
  });

  it("says so plainly when nothing arrived", () => {
    expect(refreshSummaryMessage([{ feedId, outcome: "unchanged" }])).toBe(
      "Checked 1 feed. Nothing new.",
    );
  });

  it("uses the singular for one article", () => {
    expect(
      refreshSummaryMessage([{ feedId, outcome: "updated", newItemCount: 1 }]),
    ).toBe("Checked 1 feed. 1 new article.");
  });

  // A feed another run holds was not checked by this one, so counting it as
  // checked would overstate what just happened.
  it("does not count a feed another run already held", () => {
    expect(
      refreshSummaryMessage([
        { feedId: "a", outcome: "unchanged" },
        { feedId: "b", outcome: "in_progress" },
      ]),
    ).toBe("Checked 1 feed. Nothing new. 1 was already refreshing.");
  });

  it("reports a refresh that was entirely already running", () => {
    expect(
      refreshSummaryMessage([
        { feedId: "a", outcome: "in_progress" },
        { feedId: "b", outcome: "in_progress" },
      ]),
    ).toBe("These feeds are already refreshing.");
  });

  it("keeps a busy service apart from a broken feed", () => {
    expect(
      refreshSummaryMessage([
        { feedId: "a", outcome: "unchanged" },
        { feedId: "b", outcome: "busy" },
        {
          feedId: "c",
          outcome: "failed",
          errorCategory: "not_found",
          permanent: true,
        },
      ]),
    ).toBe("Checked 3 feeds. Nothing new. 1 was busy. 1 could not be reached.");
  });
});

describe("a single feed's result", () => {
  it("names what arrived", () => {
    expect(
      feedRefreshMessage({ feedId, outcome: "updated", newItemCount: 3 }),
    ).toBe("3 new articles.");
  });

  it("says nothing new rather than nothing at all", () => {
    expect(feedRefreshMessage({ feedId, outcome: "unchanged" })).toBe(
      "No new articles.",
    );
  });

  it("reports a refresh already under way", () => {
    expect(feedRefreshMessage({ feedId, outcome: "in_progress" })).toBe(
      "This feed is already refreshing.",
    );
  });

  it("blames the right side when the fetch service is busy", () => {
    expect(feedRefreshMessage({ feedId, outcome: "busy" })).toBe(
      "Feedline was busy. Try this feed again in a moment.",
    );
  });

  it("carries the reason a failing feed failed", () => {
    expect(
      feedRefreshMessage({
        feedId,
        outcome: "failed",
        errorCategory: "not_found",
        permanent: true,
      }),
    ).toBe("Permanent 404 failure. This feed may no longer be available.");
  });
});

describe("failure reasons", () => {
  it.each([
    ["timeout", false, "Temporary timeout. Automatic retry is scheduled."],
    [
      "network",
      false,
      "Temporary network failure. Automatic retry is scheduled.",
    ],
    [
      "not_found",
      true,
      "Permanent 404 failure. This feed may no longer be available.",
    ],
    [
      "redirect_policy",
      true,
      "Permanent policy failure. Check the feed URL or access policy.",
    ],
  ])("explains %s", (category, permanent, expected) => {
    expect(feedFailureReason(category, permanent)).toBe(expected);
  });

  // A feed can be in error with no failing attempt row left to name it, and
  // "Error" with no explanation is worse than a general one.
  it("still explains a failure with no category", () => {
    expect(feedFailureReason(null, false)).toBe(
      "Temporary feed failure. Automatic retry is scheduled.",
    );
    expect(feedFailureReason(null, true)).toBe(
      "Permanent policy failure. Check the feed URL or access policy.",
    );
  });
});

describe("new items", () => {
  it("names the count the reader can take", () => {
    expect(newItemsLabel(7)).toBe("7 new articles");
    expect(newItemsLabel(1)).toBe("1 new article");
  });
});
