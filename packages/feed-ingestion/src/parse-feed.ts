import { DOMParser } from "@xmldom/xmldom";

import type { ParsedFeed, ParseFeedOptions } from "./contract";
import { FeedParserError } from "./errors";
import { normalizeAtom } from "./formats/atom";
import { normalizeRdf } from "./formats/rdf";
import { normalizeRss } from "./formats/rss";
import { localName } from "./xml";

export function parseFeed(
  xml: string,
  options: ParseFeedOptions = {},
): ParsedFeed {
  if (!xml.trim())
    throw new FeedParserError("empty_input", "Feed XML is empty");
  const parserErrors: string[] = [];
  const document = new DOMParser({
    errorHandler: (message) => {
      if (!isRecoverableEntityError(message)) parserErrors.push(message);
    },
  }).parseFromString(xml, "application/xml");
  const root = document.documentElement;
  if (!root || localName(root) === "parsererror") {
    throw new FeedParserError(
      "malformed_xml",
      parserErrors[0] ?? "Feed XML is malformed",
    );
  }
  const rootName = localName(root);
  try {
    const result =
      rootName === "rss"
        ? normalizeRss(root, options.sourceUrl, "rss2")
        : rootName === "feed"
          ? normalizeAtom(root, options.sourceUrl)
          : rootName === "rdf"
            ? normalizeRdf(root, options.sourceUrl)
            : null;
    if (result) {
      if (parserErrors.length > 0) {
        if (result.entries.length === 0) {
          throw new FeedParserError(
            "malformed_xml",
            parserErrors[0] ?? "Feed XML is malformed",
          );
        }
        result.diagnostics.push({
          code: "malformed_xml",
          message: parserErrors[0] ?? "Feed XML is malformed",
        });
      }
      return result;
    }
  } catch {
    if (parserErrors.length > 0) {
      throw new FeedParserError(
        "malformed_xml",
        parserErrors[0] ?? "Feed XML is malformed",
      );
    }
    throw new FeedParserError(
      "missing_feed_structure",
      "Recognized feed XML is missing its required structure",
    );
  }
  throw new FeedParserError(
    "unsupported_format",
    `Unsupported feed root element: ${root.nodeName}`,
  );
}

function isRecoverableEntityError(message: string): boolean {
  return /entity not found:&(?:bull|copy|hellip|ldquo|laquo|lsquo|mdash|nbsp|ndash|raquo|rdquo|rsquo|trade);/i.test(
    message,
  );
}
