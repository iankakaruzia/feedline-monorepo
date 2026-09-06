import { DOMParser } from "@xmldom/xmldom";

import { normalizeCanonicalUrl } from "./canonical-url.js";
import { FeedParserError } from "./errors.js";
import { OPML_MAX_ENTRIES } from "./opml-limits.js";
import {
  attributeOf,
  childElements,
  localName,
  normalizeHtmlEntities,
} from "./xml.js";

export { OPML_MAX_BYTES, OPML_MAX_ENTRIES } from "./opml-limits.js";

export type OpmlEntry = {
  /** `title`, else `text`, else null when the outline carries neither. */
  title: string | null;
  /** The `xmlUrl` exactly as the file wrote it. */
  feedUrl: string;
  canonicalUrl: string;
  siteUrl: string | null;
  /** Nearest enclosing outline's label; null means Uncategorized. */
  categoryName: string | null;
};

export type OpmlParseResult = {
  /** Document order, including repeated URLs. Classification is the caller's job. */
  entries: OpmlEntry[];
  /** Outlines carrying an `xmlUrl` that could not be canonicalized. */
  invalidUrlCount: number;
};

export function parseOpml(input: string): OpmlParseResult {
  if (!input.trim())
    throw new FeedParserError("empty_input", "OPML file is empty");

  const parserErrors: string[] = [];
  const document = new DOMParser({
    errorHandler: (levelOrMessage, message) => {
      parserErrors.push(message ?? levelOrMessage);
    },
  }).parseFromString(normalizeHtmlEntities(input), "application/xml");

  const root = document.documentElement;
  if (!root || localName(root) === "parsererror" || parserErrors.length > 0) {
    throw new FeedParserError(
      "malformed_xml",
      parserErrors[0] ?? "OPML file is malformed",
    );
  }
  if (localName(root) !== "opml") {
    throw new FeedParserError(
      "unsupported_format",
      `Not an OPML document: <${root.nodeName}>`,
    );
  }

  const body = childElements(root, "body")[0];
  if (!body) {
    throw new FeedParserError(
      "missing_feed_structure",
      "OPML document has no <body>",
    );
  }

  const entries: OpmlEntry[] = [];
  let invalidUrlCount = 0;

  const visit = (element: Element, categoryName: string | null): void => {
    for (const outline of childElements(element, "outline")) {
      const label =
        attributeOf(outline, "title") ?? attributeOf(outline, "text");
      const feedUrl = attributeOf(outline, "xmlurl");

      if (feedUrl) {
        const canonicalUrl = normalizeCanonicalUrl(feedUrl);
        if (canonicalUrl) {
          if (entries.length >= OPML_MAX_ENTRIES) {
            throw new FeedParserError(
              "too_many_entries",
              `OPML file holds more than ${OPML_MAX_ENTRIES} feeds`,
            );
          }
          entries.push({
            title: label,
            feedUrl,
            canonicalUrl,
            siteUrl: normalizeCanonicalUrl(
              attributeOf(outline, "htmlurl") ?? "",
              canonicalUrl,
            ),
            categoryName,
          });
        } else {
          invalidUrlCount += 1;
        }
      }

      // An outline that names itself is a category for whatever it contains,
      // whether or not it also carries a feed of its own.
      visit(outline, label ?? categoryName);
    }
  };

  visit(body, null);

  return { entries, invalidUrlCount };
}
