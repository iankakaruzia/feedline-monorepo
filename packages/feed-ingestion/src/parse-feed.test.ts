import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FeedParserError } from "./errors.js";
import { createItemFingerprint, createLegacyItemFingerprint } from "./index";
import { parseFeed } from "./index.js";

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
}

describe("parseFeed", () => {
  it("creates fingerprints from normalized title, summary, and publication time", () => {
    expect(
      createItemFingerprint(
        "  Same   title ",
        "Summary <strong>text</strong>",
        new Date("2024-01-15T10:30:00.000Z"),
      ),
    ).toBe(
      createItemFingerprint(
        "Same title",
        "Summary text",
        new Date("2024-01-15T10:30:00.000Z"),
      ),
    );
  });

  it("retains the legacy title, summary, and content fingerprint algorithm", () => {
    expect(
      createLegacyItemFingerprint("Title", "Summary", "<p>Content</p>"),
    ).toBe("fb29e7ff67156c9b58b0d1a1cb475c20e691c3b7d5fea924bc7adb7fe60b1bf9");
  });

  it("exposes the legacy fingerprint from raw feed values", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item>
        <guid>stable-guid</guid><title>Legacy title</title>
        <description>Summary   text</description>
        <content:encoded xmlns:content="http://purl.org/rss/1.0/modules/content/"><![CDATA[<p>Legacy</p>]]></content:encoded>
      </item></channel></rss>`,
    );
    const entry = result.entries[0];

    expect(entry?.summary).toBe("Summary text");
    expect(entry?.legacyFingerprint).toBe(
      createLegacyItemFingerprint(
        "Legacy title",
        "Summary   text",
        "<p>Legacy</p>",
      ),
    );
  });

  it("normalizes an RSS 2.0 channel and item", () => {
    const result = parseFeed(
      `<?xml version="1.0"?>
      <rss version="2.0">
        <channel>
          <title>Example &amp; News</title>
          <description>A useful feed</description>
          <link>https://example.com/</link>
          <item>
            <guid>post-1</guid>
            <link>https://example.com/post-1</link>
            <title>Hello &amp; goodbye</title>
            <author>Ada Lovelace</author>
            <pubDate>Mon, 15 Jan 2024 10:30:00 GMT</pubDate>
            <description>Short summary</description>
          </item>
        </channel>
      </rss>`,
    );

    expect(result).toEqual({
      format: "rss2",
      title: "Example & News",
      description: "A useful feed",
      siteUrl: "https://example.com/",
      iconUrl: null,
      entries: [
        {
          identity: "post-1",
          identityKind: "guid",
          legacyFingerprint:
            "a7cf88ebd92b9808d5d7673e14f82b498b4577f5009b26e1416c7b24b23293c0",
          url: "https://example.com/post-1",
          title: "Hello & goodbye",
          author: "Ada Lovelace",
          publishedAt: new Date("2024-01-15T10:30:00.000Z"),
          summary: "Short summary",
          contentHtml: null,
        },
      ],
      diagnostics: [],
    });
  });

  it("decodes declared Windows-1252 byte input before parsing", () => {
    const xml = `<?xml version="1.0" encoding="windows-1252"?>
      <rss><channel><title>Caf\u00e9 \u20ac</title>
        <item><guid>1</guid><title>Cr\u00e8me br\u00fbl\u00e9</title></item>
      </channel></rss>`;
    const bytes = Uint8Array.from(
      Array.from(xml, (character) => character.charCodeAt(0)).map((code) =>
        code === 0x20ac ? 0x80 : code > 0xff ? 0x3f : code,
      ),
    );

    expect(parseFeed(bytes).title).toBe("Café €");
    expect(parseFeed(bytes).entries[0]?.title).toBe("Crème brûlé");
  });

  it("decodes declared ISO-8859-1 bytes with ISO-8859-1 semantics", () => {
    const prefix = `<?xml version="1.0" encoding="iso-8859-1"?>
      <rss><channel><title>Latin `;
    const suffix = `</title><item><guid>1</guid><title>Entry</title>
      </item></channel></rss>`;
    const bytes = Uint8Array.from([
      ...Array.from(prefix, (character) => character.charCodeAt(0)),
      0x80,
      ...Array.from(suffix, (character) => character.charCodeAt(0)),
    ]);

    expect(parseFeed(bytes).title).toBe("Latin \u0080");
  });

  it("decodes HTML entities once without decoding escaped entities twice", () => {
    const result = parseFeed(
      `<rss><channel><title>A &amp;amp; B &amp;mdash; C &amp;</title>
        <item><guid>1</guid><title>R&amp;D &#8217; notes</title></item>
      </channel></rss>`,
    );

    expect(result.title).toBe("A &amp; B &mdash; C &");
    expect(result.entries[0]?.title).toBe("R&D ’ notes");
  });

  it("decodes named and numeric entities inside CDATA once", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid>
        <title><![CDATA[A &mdash; B &#8217; C &amp;amp;]]></title>
        <description><![CDATA[Summary &hellip;]]></description>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.title).toBe("A — B ’ C &amp;");
    expect(result.entries[0]?.summary).toBe("Summary …");
  });

  it("does not double-decode ordinary text next to CDATA", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid>
        <title>A &amp;amp; <![CDATA[B &amp;amp;]]></title>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.title).toBe("A &amp; B &amp;");
  });

  it.each([
    ["Monday, 15 Jan 2024 10:30:00 +0530", "2024-01-15T05:00:00.000Z"],
    ["15 Jan 2024 10:30:00 -0400", "2024-01-15T14:30:00.000Z"],
    ["Mon, 15 Jan 2024 10:30:00 PST", "2024-01-15T18:30:00.000Z"],
    ["2024.01.15 10:30:00", "2024-01-15T10:30:00.000Z"],
  ])("parses common date variant %s", (value, expected) => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid>
        <title>Entry</title><pubDate>${value}</pubDate>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.publishedAt).toEqual(new Date(expected));
  });

  it("keeps valid entries when optional fields contain invalid values", () => {
    const result = parseFeed(
      `<feed><title>Feed</title><entry><id>1</id><title>Entry</title>
        <published>not-a-date</published><author></author>
      </entry></feed>`,
    );

    expect(result.entries).toEqual([
      expect.objectContaining({
        identity: "1",
        author: null,
        summary: null,
        contentHtml: null,
        publishedAt: null,
      }),
    ]);
  });

  it("normalizes RSS 2.0 content, namespaces, fallbacks, and relative URLs", () => {
    const result = parseFeed(fixture("rss-2.xml"), {
      sourceUrl: "https://example.com/feed.xml",
    });

    expect(result.format).toBe("rss2");
    expect(result.title).toBe("Example & News");
    expect(result.siteUrl).toBe("https://example.com/");
    expect(result.iconUrl).toBe("https://example.com/icon.png");
    expect(result.diagnostics).toEqual([]);
    expect(result.entries).toEqual([
      {
        identity: "item-1",
        identityKind: "guid",
        legacyFingerprint:
          "0e163cb646e4e79b290ccf928ec9df14af2e89f063008805040ad8e8e34c8515",
        url: "https://example.com/posts/one",
        title: "First — post",
        author: "Ada",
        publishedAt: new Date("2024-01-15T10:30:00.000Z"),
        summary: "Summary",
        contentHtml: "<p>Full content</p>",
      },
      {
        identity:
          "b5db15c9cf2464ad83e010170526ab34f43c6a837947917c33ac02a7cb70edc2",
        identityKind: "fingerprint",
        legacyFingerprint:
          "b5db15c9cf2464ad83e010170526ab34f43c6a837947917c33ac02a7cb70edc2",
        url: null,
        title: "Second post",
        author: null,
        publishedAt: null,
        summary: "No optional metadata",
        contentHtml: null,
      },
    ]);
  });

  it("normalizes Atom entries and prefers alternate links", () => {
    const result = parseFeed(fixture("atom-1.xml"), {
      sourceUrl: "https://atom.example/feed.xml",
    });

    expect(result).toMatchObject({
      format: "atom1",
      title: "Atom Journal",
      description: "Atom description",
      siteUrl: "https://atom.example/",
      iconUrl: "https://atom.example/icon.svg",
    });
    expect(result.entries).toEqual([
      {
        identity: "tag:atom.example,2024:one",
        identityKind: "guid",
        legacyFingerprint:
          "fe25028824ac22814be20e0f0c0e116119e4a6a1edbc1ac297745570a1a259fb",
        url: "https://atom.example/one",
        title: "Atom entry",
        author: "Grace Hopper",
        publishedAt: new Date("2024-01-15T10:30:00.000Z"),
        summary: "Atom summary",
        contentHtml: "<p>Atom content</p>",
      },
    ]);
  });

  it("normalizes RSS 1.0 RDF channel and items", () => {
    const result = parseFeed(fixture("rss-1-rdf.xml"), {
      sourceUrl: "https://rdf.example/feed.xml",
    });

    expect(result).toMatchObject({
      format: "rss1",
      title: "RDF Journal",
      description: "RDF description",
      siteUrl: "https://rdf.example/",
      iconUrl: "https://rdf.example/icon.png",
    });
    expect(result.entries).toEqual([
      {
        identity: "https://rdf.example/item-2",
        identityKind: "guid",
        legacyFingerprint:
          "3a94601d4a32d7aa81ef988f1f58c87f9a2e67c15840a0794333c6406b434153",
        url: "https://rdf.example/item-2",
        title: "RDF item two",
        author: "Linus",
        publishedAt: new Date("2024-01-16T10:30:00.000Z"),
        summary: "RDF summary two",
        contentHtml: null,
      },
      {
        identity: "https://rdf.example/item-1",
        identityKind: "guid",
        legacyFingerprint:
          "e7558f2206817d688ba26bcc1631f0b317a5649a88dd9e036a67e61b0fb6ed2d",
        url: "https://rdf.example/item-1",
        title: "RDF item one",
        author: "Linus",
        publishedAt: new Date("2024-01-15T10:30:00.000Z"),
        summary: "RDF summary one",
        contentHtml: "<p>RDF content</p>",
      },
    ]);
  });

  it("returns usable entries and diagnostics for partially malformed XML", () => {
    const result = parseFeed(fixture("malformed-partial.xml"));

    expect(result.entries.map((entry) => entry.identity)).toEqual([
      "safe-1",
      "safe-2",
    ]);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "malformed_xml" }),
    ]);
  });

  it("throws a clear typed error for fully broken XML", () => {
    expect(() => parseFeed(fixture("malformed-broken.xml"))).toThrowError(
      expect.objectContaining({
        name: "FeedParserError",
        code: "malformed_xml",
      }),
    );
  });

  it("throws a clear typed error for unsupported XML roots", () => {
    expect(() =>
      parseFeed("<html><body>not a feed</body></html>"),
    ).toThrowError(
      new FeedParserError(
        "unsupported_format",
        "Unsupported feed root element: html",
      ),
    );
  });

  it("throws stable errors for empty and structurally incomplete feeds", () => {
    expect(() => parseFeed(" \n ")).toThrowError(
      expect.objectContaining({ code: "empty_input" }),
    );
    expect(() => parseFeed("<rss><not-channel /></rss>")).toThrowError(
      expect.objectContaining({ code: "missing_feed_structure" }),
    );
  });

  it("creates stable fingerprints when entries have no GUID or URL", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title>
        <item><title>Same title</title><description>First</description></item>
        <item><title>Same title</title><description>Second</description></item>
      </channel></rss>`,
    );

    expect(result.entries[0]?.identityKind).toBe("fingerprint");
    expect(result.entries[1]?.identityKind).toBe("fingerprint");
    expect(result.entries[0]?.identity).toMatch(/^[a-f0-9]{64}$/);
    expect(result.entries[0]?.identity).not.toBe(result.entries[1]?.identity);
  });

  it.each([
    [
      "RSS",
      `<rss><channel><title>Feed</title><item><title>  Same title  </title>
        <description>Summary <strong>text</strong></description>
        <pubDate>2024-01-15T10:30:00+00:00</pubDate></item></channel></rss>`,
      `<rss><channel><title>Feed</title><item><title>Same   title</title>
        <description>Summary text</description>
        <pubDate>Mon, 15 Jan 2024 10:30:00 GMT</pubDate></item></channel></rss>`,
    ],
    [
      "Atom",
      `<feed><title>Feed</title><entry><title>  Same title  </title>
        <summary>Summary <strong>text</strong></summary>
        <published>2024-01-15T10:30:00+00:00</published></entry></feed>`,
      `<feed><title>Feed</title><entry><title>Same   title</title>
        <summary>Summary text</summary>
        <published>Mon, 15 Jan 2024 10:30:00 GMT</published></entry></feed>`,
    ],
    [
      "RDF",
      `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><channel><title>Feed</title></channel>
        <item><title>  Same title  </title><description>Summary <strong>text</strong></description>
        <date>2024-01-15T10:30:00+00:00</date></item></rdf:RDF>`,
      `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><channel><title>Feed</title></channel>
        <item><title>Same   title</title><description>Summary text</description>
        <date>Mon, 15 Jan 2024 10:30:00 GMT</date></item></rdf:RDF>`,
    ],
  ])(
    "uses the normalized fallback fingerprint for %s",
    (_format, first, second) => {
      const firstEntry = parseFeed(first).entries[0];
      const secondEntry = parseFeed(second).entries[0];

      expect(firstEntry?.identityKind).toBe("fingerprint");
      expect(firstEntry?.identity).toBe(secondEntry?.identity);
    },
  );

  it("keeps GUID and URL identity precedence over fallback fingerprints", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title>
      <item><guid>stable-guid</guid><link>/article</link><title>Entry</title></item>
      <item><link>/article</link><title>Entry</title></item>
    </channel></rss>`,
      { sourceUrl: "https://example.com/feed.xml" },
    );

    expect(
      result.entries.map(({ identity, identityKind }) => [
        identity,
        identityKind,
      ]),
    ).toEqual([
      ["stable-guid", "guid"],
      ["https://example.com/article", "url"],
    ]);
  });

  it("prefers an Atom author name over email metadata", () => {
    const result = parseFeed(
      `<feed><title>Feed</title><entry><id>1</id><title>Entry</title>
        <author><name>Ada Lovelace</name><email>ada@example.com</email></author>
      </entry></feed>`,
    );

    expect(result.entries[0]?.author).toBe("Ada Lovelace");
  });

  it("falls back to the Atom feed author", () => {
    const result = parseFeed(
      `<feed><title>Feed</title><author><name>Feed Author</name></author>
        <entry><id>1</id><title>Entry</title></entry>
      </feed>`,
    );

    expect(result.entries[0]?.author).toBe("Feed Author");
  });

  it("normalizes timezone-less dates as UTC", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid><title>Entry</title>
        <pubDate>2024-01-15T10:30:00</pubDate>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.publishedAt).toEqual(
      new Date("2024-01-15T10:30:00.000Z"),
    );
  });

  it("decodes escaped RSS full HTML content", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid><title>Entry</title>
        <content:encoded xmlns:content="http://purl.org/rss/1.0/modules/content/">&lt;p&gt;HTML&lt;/p&gt;</content:encoded>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.contentHtml).toBe("<p>HTML</p>");
  });

  it("decodes escaped RSS HTML when text precedes the markup", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid><title>Entry</title>
        <content:encoded xmlns:content="http://purl.org/rss/1.0/modules/content/">Intro &lt;p&gt;HTML&lt;/p&gt;</content:encoded>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.contentHtml).toBe("Intro <p>HTML</p>");
  });

  it("normalizes timezone-less RFC dates as UTC", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid><title>Entry</title>
        <pubDate>Mon, 15 Jan 2024 10:30:00</pubDate>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.publishedAt).toEqual(
      new Date("2024-01-15T10:30:00.000Z"),
    );
  });

  it("normalizes space-separated timezone-less timestamps as UTC", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid><title>Entry</title>
        <pubDate>2024-01-15 10:30:00</pubDate>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.publishedAt).toEqual(
      new Date("2024-01-15T10:30:00.000Z"),
    );
  });

  it("normalizes fractional space-separated timestamps as UTC", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid><title>Entry</title>
        <pubDate>2024-01-15 10:30:00.123</pubDate>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.publishedAt).toEqual(
      new Date("2024-01-15T10:30:00.123Z"),
    );
  });

  it("rejects impossible calendar dates", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid><title>Entry</title>
        <pubDate>2024-02-30T10:30:00Z</pubDate>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.publishedAt).toBeNull();
  });

  it("preserves invalid numeric entities without throwing", () => {
    const result = parseFeed(
      `<rss><channel><title>Bad &#x110000; title</title>
        <item><guid>1</guid><title>Good &#x1F600;</title></item>
      </channel></rss>`,
    );

    expect(result.title).toBeTruthy();
    expect(result.entries[0]?.title).toContain("😀");
  });

  it("orders RDF entries according to rdf:Seq references", () => {
    const result = parseFeed(fixture("rss-1-rdf.xml"), {
      sourceUrl: "https://rdf.example/feed.xml",
    });

    expect(result.entries.map((entry) => entry.identity)).toEqual([
      "https://rdf.example/item-2",
      "https://rdf.example/item-1",
    ]);
  });

  it("diagnoses RDF sequence references that do not resolve to an item", () => {
    const result = parseFeed(
      `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
        <channel><title>RDF</title><items><rdf:Seq>
          <rdf:li rdf:resource="missing-item" />
        </rdf:Seq></items></channel>
        <item rdf:about="present-item"><title>Present</title></item>
      </rdf:RDF>`,
      { sourceUrl: "https://rdf.example/feed.xml" },
    );

    expect(result.entries).toEqual([]);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "sequence_item_missing" }),
    ]);
  });

  it("uses rich RSS descriptions as full HTML when no encoded content exists", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid><title>Entry</title>
        <description><![CDATA[<p>Article body</p>]]></description>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.contentHtml).toBe("<p>Article body</p>");
  });

  it("preserves escaped text inside CDATA HTML", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid><title>Entry</title>
        <content:encoded xmlns:content="http://purl.org/rss/1.0/modules/content/"><![CDATA[<p>&lt;tag&gt;</p>]]></content:encoded>
      </item></channel></rss>`,
    );

    expect(result.entries[0]?.contentHtml).toBe("<p>&lt;tag&gt;</p>");
  });

  it("sanitizes full content and keeps summaries as plain text", () => {
    const result = parseFeed(
      `<rss><channel><title>Feed</title><item><guid>1</guid>
        <title>Entry</title>
        <description><![CDATA[Summary <strong>text</strong><script>evil()</script>]]></description>
        <content:encoded xmlns:content="http://purl.org/rss/1.0/modules/content/"><![CDATA[
          <h2>Article</h2><p onclick="evil()">Body</p>
          <a href="/article">Read</a><img src="/hero.png">
        ]]></content:encoded>
      </item></channel></rss>`,
      { sourceUrl: "https://example.com/feed.xml" },
    );

    expect(result.entries[0]).toMatchObject({
      summary: "Summary text",
      contentHtml: expect.stringContaining("<h2>Article</h2>"),
    });
    expect(result.entries[0]?.contentHtml).toContain(
      'href="https://example.com/article"',
    );
    expect(result.entries[0]?.contentHtml).toContain(
      'src="https://example.com/hero.png"',
    );
    expect(result.entries[0]?.contentHtml).toContain('alt=""');
    expect(result.entries[0]?.contentHtml).not.toContain("onclick");
  });
});
