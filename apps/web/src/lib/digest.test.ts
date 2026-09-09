import { describe, expect, it } from "vitest";

import {
  describeDigestVolume,
  describeDigestWindow,
  describeSectionCount,
  getDigestEmptyState,
} from "./digest";
import { formatFeedDate } from "./feed-items";

const now = new Date("2026-09-08T18:00:00.000Z");
const yesterdayEvening = new Date("2026-09-07T18:14:00.000Z");

describe("digest window copy", () => {
  it("names the visit it is measuring from", () => {
    const copy = describeDigestWindow(
      "previous-visit",
      yesterdayEvening,
      now,
      "en-GB",
    );
    expect(copy.lead).toBe("Everything that arrived since you were last here");
    expect(copy.note).toBeNull();
    expect(copy.startedAt).toEqual(
      formatFeedDate(yesterdayEvening, now, "en-GB"),
    );
  });

  it("tells a first-time reader why the window is a day", () => {
    const copy = describeDigestWindow("first-visit", yesterdayEvening, now);
    expect(copy.lead).toContain("last 24 hours");
    expect(copy.note).toContain("first visit");
  });

  it("says a long absence was cut short rather than pretending it was not", () => {
    const copy = describeDigestWindow("capped", yesterdayEvening, now);
    expect(copy.lead).toContain("last seven days");
    expect(copy.note).toContain("away longer");
  });

  it("tells a guest that an account is what makes the window real", () => {
    const copy = describeDigestWindow("guest", yesterdayEvening, now);
    expect(copy.lead).toContain("last 24 hours");
    expect(copy.note).toContain("Sign up");
  });
});

describe("digest volume", () => {
  it("states the exact totals the selection was drawn from", () => {
    expect(
      describeDigestVolume({
        highlightCount: 24,
        newItemCount: 142,
        categoryCount: 5,
      }),
    ).toBe("24 highlights from 142 new articles across 5 categories.");
  });

  it("counts one of anything in the singular", () => {
    expect(
      describeDigestVolume({
        highlightCount: 1,
        newItemCount: 1,
        categoryCount: 1,
      }),
    ).toBe("1 highlight from 1 new article across 1 category.");
  });

  it("shows a section against the total behind it", () => {
    expect(describeSectionCount(6, 31)).toBe("6 of 31 new articles");
    expect(describeSectionCount(1, 1)).toBe("1 of 1 new article");
  });
});

describe("an empty digest", () => {
  const startedAt = "1 day ago";

  it("offers feeds to a reader who follows nothing", () => {
    expect(
      getDigestEmptyState({
        hasSubscriptions: false,
        reason: "first-visit",
        startedAt,
      }),
    ).toMatchObject({
      title: "Nothing to catch up on yet",
      action: "follow-feeds",
    });
  });

  it("says the feeds were quiet when the window is a fallback one", () => {
    expect(
      getDigestEmptyState({
        hasSubscriptions: true,
        reason: "guest",
        startedAt,
      }),
    ).toMatchObject({
      title: "Nothing arrived in the last 24 hours",
      action: "browse",
    });
  });

  it("restates the window when there was a real visit to measure from", () => {
    const empty = getDigestEmptyState({
      hasSubscriptions: true,
      reason: "previous-visit",
      startedAt,
    });
    expect(empty.title).toBe("You missed nothing");
    expect(empty.description).toContain("1 day ago");
  });
});
