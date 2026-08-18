import type { FeedDiagnostic, ParsedEntry, ParsedFeed } from "../contract";
import {
  attributeOf,
  childElements,
  childText,
  fingerprint,
  firstChild,
  firstNonEmpty,
  htmlContentOf,
  parseDate,
  resolveUrl,
  textOf,
} from "../xml";

export function normalizeRdf(root: Element, sourceUrl?: string): ParsedFeed {
  const channel = firstChild(root, "channel");
  if (!channel) throw new Error("missing channel");
  const diagnostics: FeedDiagnostic[] = [];
  const entries = childElements(root, "item")
    .map((item): ParsedEntry | null => {
      const title = childText(item, "title");
      const url = resolveUrl(childText(item, "link"), sourceUrl);
      const about = attributeOf(item, "about") ?? childText(item, "about");
      const guid = childText(item, "guid");
      const publishedText = firstNonEmpty(
        childText(item, "date"),
        childText(item, "pubdate"),
      );
      const publishedAt = parseDate(publishedText);
      const identity = firstNonEmpty(about, guid, url, title);
      if (!identity || !title) {
        diagnostics.push({
          code: "entry_skipped",
          message: "RDF item has no usable identity and title",
        });
        return null;
      }
      return {
        identity:
          about ??
          guid ??
          url ??
          fingerprint(
            title,
            textOf(firstChild(item, "description")),
            htmlContentOf(firstChild(item, "encoded")),
          ),
        identityKind: about || guid ? "guid" : url ? "url" : "fingerprint",
        url,
        title,
        author: firstNonEmpty(
          childText(item, "creator"),
          childText(item, "author"),
        ),
        publishedAt,
        summary: textOf(firstChild(item, "description")),
        contentHtml: htmlContentOf(firstChild(item, "encoded")),
      };
    })
    .filter((item): item is ParsedEntry => item !== null);
  const image = firstChild(root, "image");
  return {
    format: "rss1",
    title: childText(channel, "title") ?? "Untitled feed",
    description: childText(channel, "description"),
    siteUrl: resolveUrl(
      firstNonEmpty(childText(channel, "link"), attributeOf(channel, "about")),
      sourceUrl,
    ),
    iconUrl: resolveUrl(
      firstNonEmpty(
        attributeOf(image, "resource"),
        childText(image ?? channel, "url"),
      ),
      sourceUrl,
    ),
    entries,
    diagnostics,
  };
}
