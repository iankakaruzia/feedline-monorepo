import { describe, expect, it } from "vitest";

import { buildCommandGroups, type CommandNavigation } from "./command-actions";

const navigation: CommandNavigation = {
  categories: [
    {
      id: "category-frontend",
      name: "Frontend",
      feeds: [
        { feedId: "feed-css", title: "CSS Tricks", customTitle: null },
        { feedId: "feed-react", title: "React Blog", customTitle: "React" },
      ],
    },
    { id: "category-design", name: "Design", feeds: [] },
  ],
  uncategorized: {
    feeds: [{ feedId: "feed-atom", title: "Atom Weekly", customTitle: null }],
  },
};

function build(
  overrides: Partial<Parameters<typeof buildCommandGroups>[0]> = {},
) {
  return buildCommandGroups({
    navigation,
    layout: "standard",
    isSplitAvailable: true,
    ...overrides,
  });
}

function group(groups: ReturnType<typeof build>, name: string) {
  return groups.find((candidate) => candidate.value === name);
}

describe("what the palette offers", () => {
  it("always opens with the destinations, in a fixed order", () => {
    expect(group(build(), "Go to")?.items.map((item) => item.label)).toEqual([
      "All items",
      "Digest",
      "Saved",
      "Search",
      "Feeds",
    ]);
  });

  it("keeps every action's value unique, across groups as well as within them", () => {
    const values = build().flatMap((entry) =>
      entry.items.map((item) => item.value),
    );
    expect(new Set(values).size).toBe(values.length);
  });

  it("offers every category as somewhere to go", () => {
    expect(group(build(), "Categories")?.items).toEqual([
      {
        value: "category:category-frontend",
        label: "Frontend",
        target: { kind: "category", categoryId: "category-frontend" },
      },
      {
        value: "category:category-design",
        label: "Design",
        target: { kind: "category", categoryId: "category-design" },
      },
      {
        value: "uncategorized",
        label: "Uncategorized",
        target: { kind: "uncategorized" },
      },
    ]);
  });

  it("leaves uncategorized out when every feed is filed", () => {
    const groups = build({
      navigation: { ...navigation, uncategorized: { feeds: [] } },
    });

    expect(
      group(groups, "Categories")?.items.map((item) => item.label),
    ).toEqual(["Frontend", "Design"]);
  });

  it("offers uncategorized even when there are no categories at all", () => {
    const groups = build({
      navigation: { ...navigation, categories: [] },
    });

    expect(
      group(groups, "Categories")?.items.map((item) => item.label),
    ).toEqual(["Uncategorized"]);
  });

  it("gathers feeds from every category and from none, sorted by name", () => {
    expect(group(build(), "Feeds")?.items.map((item) => item.label)).toEqual([
      "Atom Weekly",
      "CSS Tricks",
      "React",
    ]);
  });

  it("calls a feed what the reader renamed it to", () => {
    const react = group(build(), "Feeds")?.items.find(
      (item) => item.value === "feed:feed-react",
    );
    expect(react?.label).toBe("React");
  });

  it("leaves out a heading it has nothing to put under", () => {
    const groups = build({
      navigation: { categories: [], uncategorized: { feeds: [] } },
    });
    expect(group(groups, "Categories")).toBeUndefined();
    expect(group(groups, "Feeds")).toBeUndefined();
  });

  it("still offers the destinations and layouts before navigation has loaded", () => {
    const groups = build({ navigation: undefined });
    expect(groups.map((entry) => entry.value)).toEqual(["Go to", "Layout"]);
  });
});

describe("the layout actions", () => {
  it("offers all three and marks the one already in use", () => {
    const items = group(build({ layout: "compact" }), "Layout")?.items ?? [];
    expect(items.map((item) => [item.label, item.hint])).toEqual([
      ["Standard", undefined],
      ["Compact", "Current"],
      ["Split", undefined],
    ]);
  });

  it("says why split will not look different on this window", () => {
    const items =
      group(build({ isSplitAvailable: false }), "Layout")?.items ?? [];
    expect(items.find((item) => item.label === "Split")?.hint).toBe(
      "Needs a wider window",
    );
  });

  it("does not tell the reader a layout they are already using is unavailable", () => {
    const items =
      group(build({ layout: "split", isSplitAvailable: false }), "Layout")
        ?.items ?? [];
    expect(items.find((item) => item.label === "Split")?.hint).toBe("Current");
  });
});
