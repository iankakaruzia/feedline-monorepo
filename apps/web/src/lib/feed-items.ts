export function appendUniqueItems<T extends { id: string }>(
  current: T[],
  next: T[],
) {
  const ids = new Set(current.map((item) => item.id));
  return current.concat(next.filter((item) => !ids.has(item.id)));
}

export function getSourceTitle(customTitle: string | null, title: string) {
  return customTitle?.trim() || title || "Untitled feed";
}

export function getExcerpt(summary: string | null) {
  if (!summary) return "No excerpt available.";
  const text = summary
    .replace(/<[^>]*>/gu, " ")
    .replace(/&nbsp;/gu, " ")
    .replace(/&amp;/gu, "&")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/\s+/gu, " ")
    .replace(/\s+([.,!?;:])/gu, "$1")
    .trim();
  return text || "No excerpt available.";
}

export function formatFeedDate(
  value: string | Date,
  now = new Date(),
  locale?: string | string[],
) {
  const date = new Date(value);
  const differenceSeconds = (date.getTime() - now.getTime()) / 1000;
  const absoluteSeconds = Math.abs(differenceSeconds);
  const [amount, unit] =
    absoluteSeconds < 60
      ? [differenceSeconds, "second"]
      : absoluteSeconds < 3600
        ? [differenceSeconds / 60, "minute"]
        : absoluteSeconds < 86_400
          ? [differenceSeconds / 3600, "hour"]
          : absoluteSeconds < 2_592_000
            ? [differenceSeconds / 86_400, "day"]
            : absoluteSeconds < 31_536_000
              ? [differenceSeconds / 2_592_000, "month"]
              : [differenceSeconds / 31_536_000, "year"];
  const relative = new Intl.RelativeTimeFormat(locale, {
    numeric: "always",
    style: "short",
  }).format(Math.round(amount), unit as Intl.RelativeTimeFormatUnit);

  return {
    relative,
    full: new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date),
  };
}
