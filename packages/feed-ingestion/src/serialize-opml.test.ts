import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseOpml } from "./parse-opml.js";
import { type OpmlExportDocument, serializeOpml } from "./serialize-opml.js";

function sampleOpml(): string {
  return readFileSync(
    new URL("../../../data/sample-feeds.opml", import.meta.url),
    "utf8",
  );
}

type ExportCategory = OpmlExportDocument["categories"][number];
type ExportFeed = ExportCategory["feeds"][number];

const dateCreated = new Date("2026-09-07T12:30:00.000Z");

function document(categories: ExportCategory[]): OpmlExportDocument {
  return { title: "Feedline Subscriptions", dateCreated, categories };
}

function feed(overrides: Partial<ExportFeed>): ExportFeed {
  return {
    title: "Example",
    feedUrl: "https://example.com/feed.xml",
    siteUrl: null,
    description: null,
    ...overrides,
  };
}

describe("serializeOpml", () => {
  it("writes an OPML 2.0 document with the head the sample file uses", () => {
    const xml = serializeOpml(document([]));

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<opml version="2.0">');
    expect(xml).toContain("<title>Feedline Subscriptions</title>");
    // OPML 2.0: "All date-times conform to the Date and Time Specification
    // of RFC 822", whose shape is `Wed, 01 Mar 2006 14:29:09 GMT`.
    expect(xml).toContain(
      "<dateCreated>Mon, 07 Sep 2026 12:30:00 GMT</dateCreated>",
    );
    expect(xml).toContain("<docs>https://opml.org/spec2.opml</docs>");
    expect(xml).toContain("<body>");
    expect(xml.endsWith("\n")).toBe(true);
  });

  it("nests a category's feeds inside an outline carrying text and title", () => {
    const xml = serializeOpml(
      document([
        {
          name: "Frontend",
          feeds: [
            feed({
              title: "CSS-Tricks",
              feedUrl: "https://css-tricks.com/feed/",
              siteUrl: "https://css-tricks.com/",
              description: "Tips and tricks.",
            }),
          ],
        },
      ]),
    );

    expect(xml).toContain('<outline text="Frontend" title="Frontend">');
    expect(xml).toContain(
      '<outline type="rss" text="CSS-Tricks" title="CSS-Tricks" xmlUrl="https://css-tricks.com/feed/" htmlUrl="https://css-tricks.com/" description="Tips and tricks." />',
    );
  });

  it("omits htmlUrl and description when the feed has neither", () => {
    const xml = serializeOpml(
      document([{ name: null, feeds: [feed({ title: "Bare" })] }]),
    );

    expect(xml).toContain(
      '<outline type="rss" text="Bare" title="Bare" xmlUrl="https://example.com/feed.xml" />',
    );
  });

  it("writes uncategorized feeds directly under body", () => {
    const xml = serializeOpml(
      document([{ name: null, feeds: [feed({ title: "Loose" })] }]),
    );

    expect(parseOpml(xml).entries).toEqual([
      {
        title: "Loose",
        feedUrl: "https://example.com/feed.xml",
        canonicalUrl: "https://example.com/feed.xml",
        siteUrl: null,
        categoryName: null,
      },
    ]);
  });

  it("omits a category that holds no feeds", () => {
    const xml = serializeOpml(
      document([
        { name: "Empty", feeds: [] },
        { name: "Full", feeds: [feed({})] },
      ]),
    );

    expect(xml).not.toContain("Empty");
    expect(xml).toContain('<outline text="Full" title="Full">');
  });

  it("escapes the five XML significant characters in every attribute", () => {
    const xml = serializeOpml(
      document([
        {
          name: 'Ben & Jerry\'s <"best">',
          feeds: [
            feed({
              title: "A & B <c> \"d\" 'e'",
              feedUrl: "https://example.com/feed?a=1&b=2",
              description: "5 > 3 && 2 < 4",
            }),
          ],
        },
      ]),
    );

    expect(xml).toContain(
      'text="Ben &amp; Jerry&apos;s &lt;&quot;best&quot;&gt;"',
    );
    expect(xml).toContain('xmlUrl="https://example.com/feed?a=1&amp;b=2"');
    expect(xml).toContain('description="5 &gt; 3 &amp;&amp; 2 &lt; 4"');
    expect(parseOpml(xml).entries[0]).toMatchObject({
      title: "A & B <c> \"d\" 'e'",
      categoryName: 'Ben & Jerry\'s <"best">',
    });
  });

  it("keeps non-ASCII text as UTF-8 rather than entity-encoding it", () => {
    const emoji = String.fromCodePoint(0x1f389);
    const xml = serializeOpml(
      document([
        {
          name: "Café ☕",
          feeds: [feed({ title: `日本語 — naïve ${emoji}` })],
        },
      ]),
    );

    expect(xml).toContain('text="Café ☕"');
    expect(parseOpml(xml).entries[0]).toMatchObject({
      title: `日本語 — naïve ${emoji}`,
      categoryName: "Café ☕",
    });
  });

  it("drops control characters XML cannot represent", () => {
    const bell = String.fromCharCode(7);
    const nul = String.fromCharCode(0);
    const xml = serializeOpml(
      document([
        { name: null, feeds: [feed({ title: `Bell${bell} and null${nul}` })] },
      ]),
    );

    expect(xml).toContain('text="Bell and null"');
    expect(() => parseOpml(xml)).not.toThrow();
  });

  it("survives a tab, a line break, and a carriage return in a title", () => {
    // XML normalizes literal whitespace inside an attribute value to a space
    // before a parser hands it back, so these have to be written as numeric
    // character references or the text does not round-trip.
    const tab = String.fromCharCode(9);
    const lineFeed = String.fromCharCode(10);
    const carriageReturn = String.fromCharCode(13);
    const title = `One${lineFeed}Two${tab}Three${carriageReturn}Four`;

    const xml = serializeOpml(
      document([{ name: `Cat${lineFeed}Two`, feeds: [feed({ title })] }]),
    );

    expect(xml).toContain("&#10;");
    expect(xml).toContain("&#9;");
    expect(xml).toContain("&#13;");
    expect(parseOpml(xml).entries[0]).toMatchObject({
      title,
      categoryName: `Cat${lineFeed}Two`,
    });
  });

  it("keeps a description's line breaks intact", () => {
    const lineFeed = String.fromCharCode(10);
    const description = `First line.${lineFeed}Second line.`;

    const xml = serializeOpml(
      document([{ name: null, feeds: [feed({ description })] }]),
    );

    expect(xml).toContain('description="First line.&#10;Second line."');
  });

  it("round-trips a document through the parser unchanged", () => {
    const xml = serializeOpml(
      document([
        {
          name: "Frontend",
          feeds: [
            feed({
              title: "CSS-Tricks",
              feedUrl: "https://css-tricks.com/feed/",
              siteUrl: "https://css-tricks.com/",
              description: "Tips.",
            }),
            feed({
              title: "web.dev",
              feedUrl: "https://web.dev/feed.xml",
              siteUrl: "https://web.dev/",
            }),
          ],
        },
        { name: null, feeds: [feed({ title: "Loose" })] },
      ]),
    );

    expect(parseOpml(xml)).toEqual({
      invalidUrlCount: 0,
      entries: [
        {
          title: "CSS-Tricks",
          feedUrl: "https://css-tricks.com/feed/",
          canonicalUrl: "https://css-tricks.com/feed/",
          siteUrl: "https://css-tricks.com/",
          categoryName: "Frontend",
        },
        {
          title: "web.dev",
          feedUrl: "https://web.dev/feed.xml",
          canonicalUrl: "https://web.dev/feed.xml",
          siteUrl: "https://web.dev/",
          categoryName: "Frontend",
        },
        {
          title: "Loose",
          feedUrl: "https://example.com/feed.xml",
          canonicalUrl: "https://example.com/feed.xml",
          siteUrl: null,
          categoryName: null,
        },
      ],
    });
  });

  it("round-trips the sample feeds file without losing an entry", () => {
    const original = parseOpml(sampleOpml());
    const categories = new Map<string | null, ExportCategory>();
    for (const entry of original.entries) {
      let group = categories.get(entry.categoryName);
      if (!group) {
        group = { name: entry.categoryName, feeds: [] };
        categories.set(entry.categoryName, group);
      }
      group.feeds.push({
        title: entry.title ?? entry.canonicalUrl,
        feedUrl: entry.canonicalUrl,
        siteUrl: entry.siteUrl,
        description: null,
      });
    }
    const groups = [...categories.values()];

    const reparsed = parseOpml(serializeOpml(document(groups)));

    expect(
      reparsed.entries.map((entry) => ({
        title: entry.title,
        canonicalUrl: entry.canonicalUrl,
        categoryName: entry.categoryName,
      })),
    ).toEqual(
      groups.flatMap((group) =>
        group.feeds.map((entryFeed) => ({
          title: entryFeed.title,
          canonicalUrl: entryFeed.feedUrl,
          categoryName: group.name,
        })),
      ),
    );
  });
});
