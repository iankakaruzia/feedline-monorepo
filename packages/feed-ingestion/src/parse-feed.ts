import { DOMParser } from "@xmldom/xmldom";

import type { FeedInput, ParsedFeed, ParseFeedOptions } from "./contract.js";
import { FeedParserError } from "./errors.js";
import { normalizeAtom } from "./formats/atom.js";
import { normalizeRdf } from "./formats/rdf.js";
import { normalizeRss } from "./formats/rss.js";
import { localName, normalizeHtmlEntities } from "./xml.js";

export function parseFeed(
  input: FeedInput,
  options: ParseFeedOptions = {},
): ParsedFeed {
  const xml = decodeFeedInput(input);
  if (!xml.trim())
    throw new FeedParserError("empty_input", "Feed XML is empty");
  const parserErrors: string[] = [];
  const document = new DOMParser({
    errorHandler: (levelOrMessage, message) => {
      const errorMessage = message ?? levelOrMessage;
      if (!isRecoverableEntityError(errorMessage)) {
        parserErrors.push(errorMessage);
      }
    },
  }).parseFromString(normalizeHtmlEntities(xml), "application/xml");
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

function decodeFeedInput(input: FeedInput): string {
  if (typeof input === "string") return input;
  const bytes = input;
  const declaration = new TextDecoder("ascii").decode(bytes.slice(0, 256));
  const declaredEncoding = declaration.match(
    /<\?xml[^>]+encoding=["']\s*([^"']+)\s*["']/i,
  )?.[1];
  const encoding =
    bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
      ? "utf-8"
      : bytes[0] === 0xff && bytes[1] === 0xfe
        ? "utf-16le"
        : bytes[0] === 0xfe && bytes[1] === 0xff
          ? "utf-16be"
          : (declaredEncoding ?? "utf-8");
  if (/^(?:iso[-_]8859[-_]1|latin[-_]1)$/i.test(encoding)) {
    return Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  }
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function isRecoverableEntityError(message: string): boolean {
  return /entity not found:&(?:bull|copy|hellip|ldquo|laquo|lsquo|mdash|nbsp|ndash|raquo|rdquo|rsquo|trade);/i.test(
    message,
  );
}
