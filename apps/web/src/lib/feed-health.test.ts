import { describe, expect, it } from "vitest";

import {
  compareHealth,
  describeHealthTransitions,
  type FeedHealthEntry,
  healthSummaryLine,
} from "./feed-health";

const titles = new Map([
  ["a", "CSS-Tricks"],
  ["b", "Smashing Magazine"],
  ["c", "Josh W. Comeau"],
  ["d", "web.dev"],
]);

function entries(
  states: Record<string, FeedHealthEntry["health"]>,
): FeedHealthEntry[] {
  return Object.entries(states).map(([feedId, health]) => ({
    feedId,
    health,
    permanent: false,
  }));
}

const none = new Set<string>();

describe("describeHealthTransitions", () => {
  it("stays silent on the first answer, whatever it says", () => {
    expect(
      describeHealthTransitions(
        undefined,
        entries({ a: "error" }),
        titles,
        none,
      ),
    ).toBe("");
  });

  it("stays silent when nothing changed", () => {
    const states = entries({ a: "error", b: "active" });
    expect(describeHealthTransitions(states, states, titles, none)).toBe("");
  });

  it("names a feed that recovered", () => {
    expect(
      describeHealthTransitions(
        entries({ a: "error" }),
        entries({ a: "active" }),
        titles,
        none,
      ),
    ).toBe("CSS-Tricks recovered.");
  });

  it("names a feed that started failing", () => {
    expect(
      describeHealthTransitions(
        entries({ b: "active" }),
        entries({ b: "error" }),
        titles,
        none,
      ),
    ).toBe("Smashing Magazine couldn't be refreshed.");
  });

  it("names two feeds and counts more than that", () => {
    expect(
      describeHealthTransitions(
        entries({ a: "error", b: "error", c: "active", d: "active" }),
        entries({ a: "active", b: "stale", c: "error", d: "error" }),
        titles,
        none,
      ),
    ).toBe(
      "CSS-Tricks and Smashing Magazine recovered. Josh W. Comeau and web.dev couldn't be refreshed.",
    );
    expect(
      describeHealthTransitions(
        entries({ a: "active", b: "active", c: "active" }),
        entries({ a: "error", b: "error", c: "error" }),
        titles,
        none,
      ),
    ).toBe("3 feeds couldn't be refreshed.");
  });

  // Going quiet happens over a month and asks nothing of the reader.
  it("never announces a feed going stale", () => {
    expect(
      describeHealthTransitions(
        entries({ a: "active" }),
        entries({ a: "stale" }),
        titles,
        none,
      ),
    ).toBe("");
  });

  // The reader's own refresh already said what happened to these.
  it("leaves out feeds the reader just refreshed", () => {
    expect(
      describeHealthTransitions(
        entries({ a: "error", b: "active" }),
        entries({ a: "active", b: "error" }),
        titles,
        new Set(["a"]),
      ),
    ).toBe("Smashing Magazine couldn't be refreshed.");
  });

  it("ignores feeds that were followed or unfollowed in between", () => {
    expect(
      describeHealthTransitions(
        entries({ a: "error" }),
        entries({ b: "error" }),
        titles,
        none,
      ),
    ).toBe("");
  });

  it("counts rather than guesses when a name is not known yet", () => {
    expect(
      describeHealthTransitions(
        entries({ z: "active" }),
        entries({ z: "error" }),
        titles,
        none,
      ),
    ).toBe("1 feed couldn't be refreshed.");
  });
});

describe("compareHealth", () => {
  const entry = (
    health: FeedHealthEntry["health"],
    lastCheckedAt: string | null,
    permanent = false,
  ) => ({ feedId: "a", health, permanent, lastCheckedAt });

  it("reports a change of state", () => {
    expect(
      compareHealth([entry("active", "t1")], [entry("error", "t2")]),
    ).toEqual({ stateChanged: true, checked: true });
    expect(
      compareHealth([entry("error", "t1")], [entry("error", "t1", true)]),
    ).toEqual({ stateChanged: true, checked: false });
  });

  // A failing feed can fail again for a new reason, with a new retry time,
  // and never leave `error`.
  it("reports a feed checked again without changing state", () => {
    expect(
      compareHealth([entry("error", "t1")], [entry("error", "t2")]),
    ).toEqual({ stateChanged: false, checked: true });
  });

  it("reports nothing when nothing moved", () => {
    expect(
      compareHealth([entry("active", "t1")], [entry("active", "t1")]),
    ).toEqual({ stateChanged: false, checked: false });
  });
});

describe("healthSummaryLine", () => {
  it("leads with feeds that need attention", () => {
    expect(healthSummaryLine({ active: 16, stale: 1, error: 2 })).toEqual({
      tone: "attention",
      text: "2 feeds need attention",
    });
    expect(healthSummaryLine({ active: 3, stale: 0, error: 1 })).toEqual({
      tone: "attention",
      text: "1 feed needs attention",
    });
  });

  it("calls quiet feeds quiet, not broken", () => {
    expect(healthSummaryLine({ active: 18, stale: 1, error: 0 })).toEqual({
      tone: "healthy",
      text: "18 feeds healthy, 1 quiet",
    });
    expect(healthSummaryLine({ active: 1, stale: 0, error: 0 })).toEqual({
      tone: "healthy",
      text: "1 feed healthy",
    });
    expect(healthSummaryLine({ active: 0, stale: 3, error: 0 })).toEqual({
      tone: "healthy",
      text: "3 feeds quiet",
    });
  });

  it("says nothing about a library with no feeds", () => {
    expect(healthSummaryLine({ active: 0, stale: 0, error: 0 })).toBeNull();
  });
});
