import { isValidXmlCodePoint } from "./xml.js";

/** The URL of the OPML 2.0 spec, written into `<head><docs>`. */
const OPML_DOCS_URL = "https://opml.org/spec2.opml";

export type OpmlExportFeed = {
  title: string;
  /** Written verbatim as `xmlUrl`; callers pass the canonical URL. */
  feedUrl: string;
  siteUrl: string | null;
  description: string | null;
};

/** `name: null` writes its feeds at `<body>` level, which parses back as Uncategorized. */
export type OpmlExportCategory = {
  name: string | null;
  feeds: OpmlExportFeed[];
};

export type OpmlExportDocument = {
  title: string;
  dateCreated: Date;
  /** Written in the order given; the serializer never reorders. */
  categories: OpmlExportCategory[];
};

const escapes: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/**
 * Control characters that XML cannot represent are dropped rather than
 * escaped: `&#7;` is as illegal as a raw bell, so there is nothing to escape
 * them to. A feed title that carries one is otherwise kept intact.
 */
function stripInvalidCodePoints(value: string): string {
  let result = "";
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && isValidXmlCodePoint(codePoint)) {
      result += character;
    }
  }
  return result;
}

function escapeXml(value: string): string {
  return stripInvalidCodePoints(value).replace(
    /[&<>"']/g,
    (character) => escapes[character] as string,
  );
}

function attribute(name: string, value: string): string {
  return `${name}="${escapeXml(value)}"`;
}

function feedOutline(feed: OpmlExportFeed, indent: string): string {
  const attributes = [
    'type="rss"',
    // `text` is what OPML 1.0 readers show and `title` what 2.0 readers
    // prefer, so both carry the same name rather than one being dropped.
    attribute("text", feed.title),
    attribute("title", feed.title),
    attribute("xmlUrl", feed.feedUrl),
  ];
  if (feed.siteUrl !== null)
    attributes.push(attribute("htmlUrl", feed.siteUrl));
  if (feed.description !== null) {
    attributes.push(attribute("description", feed.description));
  }
  return `${indent}<outline ${attributes.join(" ")} />`;
}

/**
 * Renders subscriptions as an OPML 2.0 subscription list, shaped like
 * `data/sample-feeds.opml` so `parseOpml` reads back what was written.
 *
 * A category holding no feeds is skipped: an outline with no `xmlUrl`
 * beneath it carries nothing an importer can act on, so writing it would
 * produce a name that vanishes on the next read.
 */
export function serializeOpml(document: OpmlExportDocument): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    `    <title>${escapeXml(document.title)}</title>`,
    `    <dateCreated>${document.dateCreated.toISOString()}</dateCreated>`,
    `    <docs>${OPML_DOCS_URL}</docs>`,
    "  </head>",
    "  <body>",
  ];

  for (const category of document.categories) {
    if (category.feeds.length === 0) continue;

    if (category.name === null) {
      for (const feed of category.feeds) {
        lines.push(feedOutline(feed, "    "));
      }
      continue;
    }

    const label = escapeXml(category.name);
    lines.push(`    <outline text="${label}" title="${label}">`);
    for (const feed of category.feeds) {
      lines.push(feedOutline(feed, "      "));
    }
    lines.push("    </outline>");
  }

  lines.push("  </body>", "</opml>", "");
  return lines.join("\n");
}
