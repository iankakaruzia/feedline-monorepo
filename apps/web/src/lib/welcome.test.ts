import { describe, expect, it } from "vitest";

import { entryKey, toggleGroup } from "./feed-selection";
import type { StarterPack } from "./starter-packs";
import {
  addProgressMessage,
  countNavigationFeeds,
  packGroups,
  selectedPackEntries,
  shouldStartOnboarding,
} from "./welcome";

const packs: StarterPack[] = [
  {
    name: "Frontend",
    description: "CSS and browsers.",
    feeds: [
      {
        title: "CSS-Tricks",
        feedUrl: "https://css-tricks.com/feed/",
        siteUrl: null,
        description: null,
      },
      {
        title: "web.dev",
        feedUrl: "https://web.dev/feed.xml",
        siteUrl: null,
        description: null,
      },
    ],
  },
  {
    name: "Design",
    description: "Interface design.",
    feeds: [
      {
        title: "Figma Blog",
        feedUrl: "https://figma.com/feed.xml",
        siteUrl: null,
        description: null,
      },
    ],
  },
];

describe("starter pack selection", () => {
  it("files each selected feed under its pack name", () => {
    const selection = new Set([entryKey(0, 1), entryKey(1, 0)]);

    expect(selectedPackEntries(selection, packs)).toEqual([
      { feedUrl: "https://web.dev/feed.xml", categoryName: "Frontend" },
      { feedUrl: "https://figma.com/feed.xml", categoryName: "Design" },
    ]);
  });

  it("selects nothing when no pack has been chosen", () => {
    expect(selectedPackEntries(new Set(), packs)).toEqual([]);
  });

  it("takes a whole pack when its card is toggled", () => {
    const selection = toggleGroup(new Set(), packGroups(packs), 0);

    expect(selectedPackEntries(selection, packs).map((e) => e.feedUrl)).toEqual(
      ["https://css-tricks.com/feed/", "https://web.dev/feed.xml"],
    );
  });

  it("keeps a deselected feed out of a chosen pack", () => {
    const wholePack = toggleGroup(new Set(), packGroups(packs), 0);
    const withoutOne = new Set(wholePack);
    withoutOne.delete(entryKey(0, 0));

    expect(selectedPackEntries(withoutOne, packs)).toEqual([
      { feedUrl: "https://web.dev/feed.xml", categoryName: "Frontend" },
    ]);
  });
});

describe("add progress", () => {
  it("announces progress and then completion", () => {
    expect(addProgressMessage(0, 5)).toBe("Added 0 of 5 feeds");
    expect(addProgressMessage(3, 5)).toBe("Added 3 of 5 feeds");
    expect(addProgressMessage(5, 5)).toBe("Finished adding 5 feeds");
  });
});

describe("navigation feed count", () => {
  it("counts categorized and uncategorized feeds", () => {
    expect(
      countNavigationFeeds({
        categories: [{ feeds: [{}, {}] }, { feeds: [] }],
        uncategorized: { feeds: [{}] },
      }),
    ).toBe(3);
  });

  it("counts nothing when the snapshot has not loaded", () => {
    expect(countNavigationFeeds(undefined)).toBe(0);
    expect(
      countNavigationFeeds({ categories: [], uncategorized: { feeds: [] } }),
    ).toBe(0);
  });
});

describe("starting onboarding", () => {
  const registeredNewcomer = {
    isGuest: false,
    feedCount: 0,
    onboardingCompletedAt: null,
  };

  it("offers onboarding to a registered reader with nothing to read", () => {
    expect(shouldStartOnboarding(registeredNewcomer)).toBe(true);
  });

  it("never interrupts a guest, who already has the curated collection", () => {
    expect(
      shouldStartOnboarding({ ...registeredNewcomer, isGuest: true }),
    ).toBe(false);
  });

  it("does not ask again once the reader skipped or finished", () => {
    expect(
      shouldStartOnboarding({
        ...registeredNewcomer,
        onboardingCompletedAt: "2026-09-06T00:00:00.000Z",
      }),
    ).toBe(false);
  });

  it("leaves a reader who already has feeds alone", () => {
    // This is what covers a converted guest: their subscriptions migrate with
    // them, so the feed count keeps them out without a rule of its own.
    expect(
      shouldStartOnboarding({ ...registeredNewcomer, feedCount: 19 }),
    ).toBe(false);
  });
});
