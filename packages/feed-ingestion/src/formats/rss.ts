import type { FeedDiagnostic, ParsedEntry, ParsedFeed } from "../contract.js";
import {
  normalizeHtmlContent,
  normalizePlainTextSummary,
} from "../normalize-content.js";
import {
  childElements,
  childText,
  createItemFingerprint,
  createLegacyItemFingerprint,
  firstChild,
  firstNonEmpty,
  htmlContentOf,
  parseDate,
  resolveUrl,
  richHtmlContentOf,
  textOf,
} from "../xml.js";

function parseItem(
  item: Element,
  sourceUrl: string | undefined,
  diagnostics: FeedDiagnostic[],
): ParsedEntry | null {
  const title = childText(item, "title");
  const url = resolveUrl(childText(item, "link"), sourceUrl);
  const guid = childText(item, "guid");
  const identity = firstNonEmpty(guid, url, title);
  if (!identity || !title) {
    diagnostics.push({
      code: "entry_skipped",
      message: "RSS item has no usable identity and title",
    });
    return null;
  }

  const content = firstChild(item, "encoded");
  const description = firstChild(item, "description");
  const rawSummary = textOf(description);
  const rawContentHtml = htmlContentOf(content);
  const publishedText = firstNonEmpty(
    childText(item, "pubdate"),
    childText(item, "date"),
  );
  const publishedAt = parseDate(publishedText);
  const normalizedSummary = normalizePlainTextSummary(textOf(description));
  return {
    identity:
      guid ??
      url ??
      createItemFingerprint(title, normalizedSummary, publishedAt),
    identityKind: guid ? "guid" : url ? "url" : "fingerprint",
    legacyFingerprint: createLegacyItemFingerprint(
      title,
      rawSummary,
      rawContentHtml,
    ),
    url,
    title,
    author: firstNonEmpty(
      childText(item, "author"),
      childText(item, "creator"),
    ),
    publishedAt,
    summary: normalizePlainTextSummary(textOf(description)),
    contentHtml: normalizeHtmlContent(
      htmlContentOf(content) ?? richHtmlContentOf(description),
      { baseUrl: sourceUrl },
    ),
  };
}

export function normalizeRss(
  root: Element,
  sourceUrl: string | undefined,
  format: "rss2" | "rss1",
): ParsedFeed {
  const channel = firstChild(root, "channel");
  if (!channel) {
    throw new Error("missing channel");
  }
  const diagnostics: FeedDiagnostic[] = [];
  const entries = childElements(channel, "item")
    .map((item) => parseItem(item, sourceUrl, diagnostics))
    .filter((item): item is ParsedEntry => item !== null);
  const image = firstChild(channel, "image");
  return {
    format,
    title: childText(channel, "title") ?? "Untitled feed",
    description: childText(channel, "description"),
    siteUrl: resolveUrl(childText(channel, "link"), sourceUrl),
    iconUrl: resolveUrl(childText(image ?? channel, "url"), sourceUrl),
    entries,
    diagnostics,
  };
}
