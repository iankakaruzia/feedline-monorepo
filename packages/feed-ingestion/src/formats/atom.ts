import type { FeedDiagnostic, ParsedEntry, ParsedFeed } from "../contract.js";
import {
  normalizeHtmlContent,
  normalizePlainTextSummary,
} from "../normalize-content.js";
import {
  atomLink,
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

function parseEntry(
  entry: Element,
  sourceUrl: string | undefined,
  diagnostics: FeedDiagnostic[],
  feedAuthor: string | null,
): ParsedEntry | null {
  const title = childText(entry, "title");
  const url = atomLink(entry, "alternate", sourceUrl);
  const atomId = childText(entry, "id");
  const identity = firstNonEmpty(atomId, url, title);
  if (!identity || !title) {
    diagnostics.push({
      code: "entry_skipped",
      message: "Atom entry has no usable identity and title",
    });
    return null;
  }
  const content = firstChild(entry, "content");
  const summary = firstChild(entry, "summary");
  const rawSummary = textOf(summary);
  const rawContentHtml = htmlContentOf(content);
  const author = firstChild(entry, "author");
  const publishedText = firstNonEmpty(
    childText(entry, "published"),
    childText(entry, "updated"),
  );
  const publishedAt = parseDate(publishedText);
  const normalizedSummary = normalizePlainTextSummary(textOf(summary));
  return {
    identity:
      atomId ??
      url ??
      createItemFingerprint(title, normalizedSummary, publishedAt),
    identityKind: atomId ? "guid" : url ? "url" : "fingerprint",
    legacyFingerprint: createLegacyItemFingerprint(
      title,
      rawSummary,
      rawContentHtml,
    ),
    url,
    title,
    author: firstNonEmpty(
      childText(author ?? entry, "name"),
      textOf(author),
      feedAuthor,
    ),
    publishedAt,
    summary: normalizePlainTextSummary(textOf(summary)),
    contentHtml: normalizeHtmlContent(htmlContentOf(content), {
      baseUrl: sourceUrl,
    }),
  };
}

export function normalizeAtom(root: Element, sourceUrl?: string): ParsedFeed {
  const diagnostics: FeedDiagnostic[] = [];
  const feedAuthorElement = firstChild(root, "author");
  const feedAuthor = firstNonEmpty(
    childText(feedAuthorElement ?? root, "name"),
    textOf(feedAuthorElement),
  );
  const entries = childElements(root, "entry")
    .map((entry) => parseEntry(entry, sourceUrl, diagnostics, feedAuthor))
    .filter((entry): entry is ParsedEntry => entry !== null);
  const logo = childText(root, "logo") ?? childText(root, "icon");
  return {
    format: "atom1",
    title: childText(root, "title") ?? "Untitled feed",
    description: firstNonEmpty(
      childText(root, "subtitle"),
      childText(root, "description"),
    ),
    siteUrl: atomLink(root, "alternate", sourceUrl),
    iconUrl: resolveUrl(logo, sourceUrl),
    entries,
    diagnostics,
  };
}
