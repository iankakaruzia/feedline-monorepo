import { parseOpml } from "@feedline-monorepo/feed-ingestion";
import { describe, expect, it } from "vitest";

import { buildOpmlExport, type OpmlExportRow } from "./opml-export";

const now = new Date("2026-09-07T12:30:00.000Z");

function row(overrides: Partial<OpmlExportRow>): OpmlExportRow {
  return {
    title: "Example",
    customTitle: null,
    canonicalUrl: "https://example.com/feed.xml",
    siteUrl: null,
    description: null,
    categoryName: null,
    categoryPosition: null,
    ...overrides,
  };
}

describe("buildOpmlExport", () => {
  it("names the file after the day it was made", () => {
    const result = buildOpmlExport({ rows: [], now });

    expect(result.filename).toBe("feedline-subscriptions-2026-09-07.opml");
  });

  it("counts the feeds and the named categories it wrote", () => {
    const result = buildOpmlExport({
      rows: [
        row({ categoryName: "Frontend", categoryPosition: 0 }),
        row({
          canonicalUrl: "https://b.example/feed.xml",
          categoryName: "Frontend",
          categoryPosition: 0,
        }),
        row({
          canonicalUrl: "https://c.example/feed.xml",
          categoryName: "Design",
          categoryPosition: 1,
        }),
        row({ canonicalUrl: "https://d.example/feed.xml" }),
      ],
      now,
    });

    expect(result.feedCount).toBe(4);
    expect(result.categoryCount).toBe(2);
  });

  it("does not count Uncategorized as a category", () => {
    const result = buildOpmlExport({ rows: [row({})], now });

    expect(result.categoryCount).toBe(0);
  });

  it("keeps the order the rows arrived in, uncategorized last", () => {
    const result = buildOpmlExport({
      rows: [
        row({
          canonicalUrl: "https://one.example/feed.xml",
          categoryName: "Frontend",
          categoryPosition: 0,
        }),
        row({
          canonicalUrl: "https://two.example/feed.xml",
          categoryName: "Design",
          categoryPosition: 1,
        }),
        row({ canonicalUrl: "https://three.example/feed.xml" }),
        row({
          canonicalUrl: "https://four.example/feed.xml",
          categoryName: "Frontend",
          categoryPosition: 0,
        }),
      ],
      now,
    });

    expect(
      parseOpml(result.content).entries.map((entry) => [
        entry.categoryName,
        entry.canonicalUrl,
      ]),
    ).toEqual([
      ["Frontend", "https://one.example/feed.xml"],
      ["Frontend", "https://four.example/feed.xml"],
      ["Design", "https://two.example/feed.xml"],
      [null, "https://three.example/feed.xml"],
    ]);
  });

  it("exports the name the reader gave a feed, not the publisher's", () => {
    const result = buildOpmlExport({
      rows: [row({ title: "Publisher name", customTitle: "My name" })],
      now,
    });

    expect(parseOpml(result.content).entries[0]?.title).toBe("My name");
  });

  it("falls back to the feed URL when a feed has no usable name", () => {
    const result = buildOpmlExport({
      rows: [row({ title: "   ", customTitle: "  " })],
      now,
    });

    expect(parseOpml(result.content).entries[0]?.title).toBe(
      "https://example.com/feed.xml",
    );
  });

  it("carries the site URL and description through", () => {
    const result = buildOpmlExport({
      rows: [
        row({
          siteUrl: "https://example.com/",
          description: "A description.",
        }),
      ],
      now,
    });

    expect(result.content).toContain('htmlUrl="https://example.com/"');
    expect(result.content).toContain('description="A description."');
  });

  it("produces a valid, empty subscription list for an account with no feeds", () => {
    const result = buildOpmlExport({ rows: [], now });

    expect(parseOpml(result.content)).toEqual({
      entries: [],
      invalidUrlCount: 0,
    });
    expect(result.feedCount).toBe(0);
  });

  it("handles a subscription list far larger than the import limit", () => {
    const rows = Array.from({ length: 600 }, (_, index) =>
      row({
        canonicalUrl: `https://feed-${index}.example/feed.xml`,
        title: `Feed ${index}`,
        categoryName: `Category ${index % 12}`,
        categoryPosition: index % 12,
      }),
    );

    const result = buildOpmlExport({ rows, now });

    expect(result.feedCount).toBe(600);
    expect(result.categoryCount).toBe(12);
    expect(result.content.match(/xmlUrl=/g)).toHaveLength(600);
  });
});
