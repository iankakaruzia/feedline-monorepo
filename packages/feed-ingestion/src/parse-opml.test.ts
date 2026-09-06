import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { OPML_MAX_ENTRIES, parseOpml } from "./parse-opml.js";

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
}

function sampleOpml(): string {
  return readFileSync(
    new URL("../../../data/sample-feeds.opml", import.meta.url),
    "utf8",
  );
}

describe("parseOpml", () => {
  it("reads a feed outline regardless of type, attribute case, or missing labels", () => {
    const result = parseOpml(fixture("opml-minimal.xml"));

    expect(result.entries).toEqual([
      {
        title: "Typed Feed",
        feedUrl: "https://typed.example/feed.xml",
        canonicalUrl: "https://typed.example/feed.xml",
        siteUrl: "https://typed.example/",
        categoryName: "Tech",
      },
      {
        title: "No type",
        feedUrl: "https://untyped.example/feed.xml",
        canonicalUrl: "https://untyped.example/feed.xml",
        siteUrl: null,
        categoryName: "Tech",
      },
      {
        title: "Lowercase attrs",
        feedUrl: "https://lowercase.example/feed.xml",
        canonicalUrl: "https://lowercase.example/feed.xml",
        siteUrl: "https://lowercase.example/",
        categoryName: "Tech",
      },
      {
        title: null,
        feedUrl: "https://bare.example/feed.xml",
        canonicalUrl: "https://bare.example/feed.xml",
        siteUrl: null,
        categoryName: null,
      },
    ]);
    expect(result.invalidUrlCount).toBe(0);
  });

  it("assigns each feed the nearest enclosing outline as its category", () => {
    const result = parseOpml(fixture("opml-deep-nesting.xml"));

    expect(
      result.entries.map((entry) => [entry.title, entry.categoryName]),
    ).toEqual([
      ["Outer Feed", "Outer"],
      ["Inner Feed", "Inner"],
      ["Hybrid", null],
      ["Child of hybrid", "Hybrid"],
    ]);
  });

  it("keeps every duplicate occurrence so the caller can classify them", () => {
    const result = parseOpml(fixture("opml-duplicate-heavy.xml"));

    expect(result.entries).toHaveLength(5);
    expect(result.entries.map((entry) => entry.canonicalUrl)).toEqual([
      "https://alpha.example/feed.xml",
      "https://beta.example/feed.xml",
      "https://alpha.example/feed.xml",
      "https://alpha.example/feed.xml",
      "https://beta.example/feed.xml",
    ]);
  });

  it("drops outlines whose feed URL cannot be canonicalized", () => {
    const result = parseOpml(fixture("opml-invalid-urls.xml"));

    expect(result.entries.map((entry) => entry.title)).toEqual(["Good"]);
    expect(result.invalidUrlCount).toBe(3);
  });

  it("returns no entries for a well-formed file with an empty body", () => {
    expect(parseOpml(fixture("opml-empty.xml"))).toEqual({
      entries: [],
      invalidUrlCount: 0,
    });
  });

  it("rejects blank input", () => {
    expect(() => parseOpml("   ")).toThrow(
      expect.objectContaining({ code: "empty_input" }),
    );
  });

  it("rejects malformed XML", () => {
    expect(() => parseOpml(fixture("opml-malformed.xml"))).toThrow(
      expect.objectContaining({ code: "malformed_xml" }),
    );
  });

  it("rejects XML that is not an OPML document", () => {
    expect(() => parseOpml(fixture("rss-2.xml"))).toThrow(
      expect.objectContaining({ code: "unsupported_format" }),
    );
  });

  it("rejects an OPML document with no body", () => {
    expect(() => parseOpml('<opml version="2.0"><head /></opml>')).toThrow(
      expect.objectContaining({ code: "missing_feed_structure" }),
    );
  });

  it("rejects a file holding more than the supported number of entries", () => {
    const outlines = Array.from(
      { length: OPML_MAX_ENTRIES + 1 },
      (_unused, index) =>
        `<outline type="rss" xmlUrl="https://example.com/${index}.xml" />`,
    ).join("");

    expect(() =>
      parseOpml(`<opml version="2.0"><body>${outlines}</body></opml>`),
    ).toThrow(expect.objectContaining({ code: "too_many_entries" }));
  });

  it("accepts a file holding exactly the supported number of entries", () => {
    const outlines = Array.from(
      { length: OPML_MAX_ENTRIES },
      (_unused, index) =>
        `<outline type="rss" xmlUrl="https://example.com/${index}.xml" />`,
    ).join("");

    expect(
      parseOpml(`<opml version="2.0"><body>${outlines}</body></opml>`).entries,
    ).toHaveLength(OPML_MAX_ENTRIES);
  });

  it("parses the supplied sample file into 20 distinct feeds across its categories", () => {
    const result = parseOpml(sampleOpml());

    expect(result.entries).toHaveLength(25);
    expect(
      new Set(result.entries.map((entry) => entry.canonicalUrl)).size,
    ).toBe(20);
    expect(result.invalidUrlCount).toBe(0);

    const categories = new Set(
      result.entries.map((entry) => entry.categoryName),
    );
    expect(categories).toEqual(
      new Set([
        "Frontend",
        "Design",
        "Backend & DevOps",
        "General Tech",
        "AI & ML",
        "Subcategory",
        null,
      ]),
    );
  });

  it("flattens the sample file's three-level outline to its nearest category", () => {
    const nested = parseOpml(sampleOpml()).entries.find(
      (entry) => entry.title === "Smashing (nested)",
    );

    expect(nested?.categoryName).toBe("Subcategory");
  });
});
