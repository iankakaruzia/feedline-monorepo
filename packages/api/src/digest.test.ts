import { describe, expect, it } from "vitest";

import {
  DIGEST_LIMIT,
  type DigestSelectionSection,
  resolveDigestWindow,
  selectDigestHighlights,
} from "./digest";

const now = new Date("2026-09-08T18:00:00.000Z");

function hoursAgo(hours: number) {
  return new Date(now.getTime() - hours * 60 * 60 * 1000);
}

describe("digest window", () => {
  it("measures from the end of the previous visit", () => {
    expect(
      resolveDigestWindow({
        now,
        previousVisitEndedAt: hoursAgo(9),
        isGuest: false,
      }),
    ).toEqual({ start: hoursAgo(9), end: now, reason: "previous-visit" });
  });

  it("shows a reader with no earlier visit the day behind them", () => {
    expect(
      resolveDigestWindow({ now, previousVisitEndedAt: null, isGuest: false }),
    ).toEqual({ start: hoursAgo(24), end: now, reason: "first-visit" });
  });

  it("caps a long absence at seven days", () => {
    const window = resolveDigestWindow({
      now,
      previousVisitEndedAt: hoursAgo(24 * 9),
      isGuest: false,
    });
    expect(window).toEqual({
      start: hoursAgo(24 * 7),
      end: now,
      reason: "capped",
    });
  });

  it("keeps a gap just inside the cap as a previous visit", () => {
    expect(
      resolveDigestWindow({
        now,
        previousVisitEndedAt: hoursAgo(24 * 7),
        isGuest: false,
      }).reason,
    ).toBe("previous-visit");
  });

  it("gives a guest the last day and its own reason", () => {
    expect(
      resolveDigestWindow({
        now,
        previousVisitEndedAt: hoursAgo(9),
        isGuest: true,
      }),
    ).toEqual({ start: hoursAgo(24), end: now, reason: "guest" });
  });

  it("does not depend on the calendar day the reader is in", () => {
    // 23:30 in Auckland is the previous morning in UTC. A day-boundary rule
    // would answer differently on either side of it; two instants cannot.
    const lateEvening = new Date("2026-09-08T11:30:00.000Z");
    const window = resolveDigestWindow({
      now: lateEvening,
      previousVisitEndedAt: new Date("2026-09-07T22:00:00.000Z"),
      isGuest: false,
    });
    expect(window.start.toISOString()).toBe("2026-09-07T22:00:00.000Z");
    expect(window.end).toBe(lateEvening);
  });
});

let nextId = 0;

function item(feedId: string, minutesAgo: number) {
  nextId += 1;
  return {
    id: `item-${String(nextId).padStart(4, "0")}`,
    feedId,
    publishedAt: new Date(now.getTime() - minutesAgo * 60 * 1000),
    receivedAt: now,
  };
}

/** `sources × perSource` articles in one category, newest first. */
function section(
  categoryId: string,
  sources: number,
  perSource: number,
): DigestSelectionSection<ReturnType<typeof item>> {
  const items: Array<ReturnType<typeof item>> = [];
  for (let source = 0; source < sources; source += 1) {
    for (let index = 0; index < perSource; index += 1) {
      items.push(item(`${categoryId}-feed-${source}`, index + 1));
    }
  }
  return { categoryId, items };
}

function shape(
  sections: Array<DigestSelectionSection<ReturnType<typeof item>>>,
) {
  return sections.map((entry) => [entry.categoryId, entry.items.length]);
}

describe("digest selection", () => {
  it("gives an equal share and passes what a quiet category cannot use", () => {
    const selected = selectDigestHighlights([
      section("frontend", 16, 2),
      section("design", 2, 1),
      section("devops", 5, 2),
      section("ai", 29, 2),
      section("newsletters", 2, 2),
    ]);

    expect(shape(selected)).toEqual([
      ["frontend", 6],
      ["design", 2],
      ["devops", 6],
      ["ai", 6],
      ["newsletters", 4],
    ]);
    expect(
      selected.reduce((total, entry) => total + entry.items.length, 0),
    ).toBe(DIGEST_LIMIT);
  });

  it("takes at most two articles from one source", () => {
    const [selected] = selectDigestHighlights([section("frontend", 1, 40)]);
    expect(selected?.items).toHaveLength(2);
  });

  it("interleaves sources before taking a second article from any of them", () => {
    const [selected] = selectDigestHighlights([section("frontend", 4, 2)], {
      limit: 5,
    });
    expect(new Set(selected?.items.map((entry) => entry.feedId)).size).toBe(4);
  });

  it("orders a section newest first even though it selects round-robin", () => {
    const [selected] = selectDigestHighlights([section("frontend", 3, 2)]);
    const instants = (selected?.items ?? []).map((entry) =>
      entry.publishedAt.getTime(),
    );
    expect(instants).toEqual([...instants].sort((a, b) => b - a));
  });

  it("gives everything to the only category that has anything", () => {
    const [selected] = selectDigestHighlights([
      section("frontend", 20, 2),
      { categoryId: "design", items: [] },
    ]);
    expect(selected?.items).toHaveLength(DIGEST_LIMIT);
  });

  it("returns fewer than the limit rather than padding", () => {
    const selected = selectDigestHighlights([
      section("frontend", 2, 1),
      section("design", 1, 1),
    ]);
    expect(shape(selected)).toEqual([
      ["frontend", 2],
      ["design", 1],
    ]);
  });

  it("drops sections that contributed nothing", () => {
    expect(
      selectDigestHighlights([
        section("frontend", 1, 1),
        { categoryId: "design", items: [] },
      ]),
    ).toEqual([expect.objectContaining({ categoryId: "frontend" })]);
  });

  it("returns nothing when nothing arrived", () => {
    expect(selectDigestHighlights([])).toEqual([]);
  });

  it("files an article with no publication date by when it arrived", () => {
    const dated = {
      id: "dated",
      feedId: "feed",
      publishedAt: new Date(now.getTime() - 60 * 60 * 1000),
      receivedAt: now,
    };
    const undated = {
      id: "undated",
      feedId: "feed",
      publishedAt: null,
      receivedAt: now,
    };
    const [selected] = selectDigestHighlights([
      { categoryId: null, items: [dated, undated] },
    ]);
    expect(selected?.items.map((entry) => entry.id)).toEqual([
      "undated",
      "dated",
    ]);
  });
});
