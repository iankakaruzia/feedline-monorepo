import type { FeedDiagnostic, ParsedEntry, ParsedFeed } from "../contract.js";
import {
  normalizeHtmlContent,
  normalizePlainTextSummary,
} from "../normalize-content.js";
import {
  attributeOf,
  childElements,
  childText,
  createItemFingerprint,
  createLegacyItemFingerprint,
  firstChild,
  firstNonEmpty,
  htmlContentOf,
  parseDate,
  resolveUrl,
  textOf,
} from "../xml.js";

export function normalizeRdf(root: Element, sourceUrl?: string): ParsedFeed {
  const channel = firstChild(root, "channel");
  if (!channel) throw new Error("missing channel");
  const diagnostics: FeedDiagnostic[] = [];
  const physicalItems = childElements(root, "item");
  const itemsByResource = new Map<string, Element>();
  for (const item of physicalItems) {
    const resource = attributeOf(item, "about");
    if (resource) {
      itemsByResource.set(resource, item);
      const resolvedResource = resolveUrl(resource, sourceUrl);
      if (resolvedResource) itemsByResource.set(resolvedResource, item);
    }
  }
  const itemsContainer = firstChild(channel, "items");
  const sequence = firstChild(itemsContainer ?? channel, "seq");
  const items = sequence
    ? childElements(sequence, "li")
        .map((reference) => {
          const resource = attributeOf(reference, "resource");
          if (!resource) {
            diagnostics.push({
              code: "sequence_item_missing",
              message: "RDF sequence member has no resource reference",
            });
            return undefined;
          }
          const normalizedResource =
            resolveUrl(resource, sourceUrl) ?? resource;
          const item =
            itemsByResource.get(normalizedResource) ??
            itemsByResource.get(resource);
          if (!item) {
            diagnostics.push({
              code: "sequence_item_missing",
              message: `RDF sequence member does not resolve to an item: ${resource}`,
            });
          }
          return item;
        })
        .filter((item): item is Element => item !== undefined)
    : physicalItems;
  const entries = items
    .map((item): ParsedEntry | null => {
      const title = childText(item, "title");
      const url = resolveUrl(childText(item, "link"), sourceUrl);
      const about = attributeOf(item, "about") ?? childText(item, "about");
      const normalizedAbout = resolveUrl(about, sourceUrl) ?? about;
      const guid = childText(item, "guid");
      const publishedText = firstNonEmpty(
        childText(item, "date"),
        childText(item, "pubdate"),
      );
      const publishedAt = parseDate(publishedText);
      const rawSummary = textOf(firstChild(item, "description"));
      const rawContentHtml = htmlContentOf(firstChild(item, "encoded"));
      const normalizedSummary = normalizePlainTextSummary(
        textOf(firstChild(item, "description")),
      );
      const identity = firstNonEmpty(normalizedAbout, guid, url, title);
      if (!identity || !title) {
        diagnostics.push({
          code: "entry_skipped",
          message: "RDF item has no usable identity and title",
        });
        return null;
      }
      return {
        identity:
          normalizedAbout ??
          guid ??
          url ??
          createItemFingerprint(title, normalizedSummary, publishedAt),
        identityKind:
          normalizedAbout || guid ? "guid" : url ? "url" : "fingerprint",
        legacyFingerprint: createLegacyItemFingerprint(
          title,
          rawSummary,
          rawContentHtml,
        ),
        url,
        title,
        author: firstNonEmpty(
          childText(item, "creator"),
          childText(item, "author"),
        ),
        publishedAt,
        summary: normalizePlainTextSummary(
          textOf(firstChild(item, "description")),
        ),
        contentHtml: normalizeHtmlContent(
          htmlContentOf(firstChild(item, "encoded")),
          { baseUrl: sourceUrl },
        ),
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
