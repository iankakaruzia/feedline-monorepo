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

export function getArticleBody(contentHtml: string | null) {
  return contentHtml
    ? { html: contentHtml, fallback: null }
    : {
        html: null,
        fallback:
          "This feed supplied an excerpt only. Read the original article for the full content.",
      };
}
