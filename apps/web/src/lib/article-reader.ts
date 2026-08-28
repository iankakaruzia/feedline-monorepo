import { normalizeHtmlContent } from "@feedline-monorepo/feed-ingestion/normalize-content";
import { formatFeedDate } from "./feed-items";

export function getArticleTitle(title: string) {
  return title.trim() || "Untitled article";
}

export function getArticleSource(sourceTitle: string) {
  return sourceTitle.trim() || "Untitled feed";
}

export function getArticleDate(
  value: Date | string | null,
  receivedAt: Date | string,
  now = new Date(),
  locale?: string | string[],
) {
  return formatFeedDate(value ?? receivedAt, now, locale);
}

export function getArticleBody(contentHtml: string | null, baseUrl?: string) {
  const html = normalizeHtmlContent(contentHtml, { baseUrl });
  return html
    ? { html, fallback: null }
    : {
        html: null,
        fallback:
          "This feed supplied an excerpt only. Read the original article for the full content.",
      };
}

export function setArticleImagesLazy(root: {
  querySelectorAll: (selector: string) => Iterable<{
    setAttribute: (name: string, value: string) => void;
  }>;
}) {
  for (const image of root.querySelectorAll("img")) {
    image.setAttribute("loading", "lazy");
  }
}
