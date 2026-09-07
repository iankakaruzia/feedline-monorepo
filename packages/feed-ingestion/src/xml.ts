import { createHash } from "node:crypto";

import { XMLSerializer } from "@xmldom/xmldom";

import { normalizePlainTextSummary } from "./normalize-content.js";

export function localName(node: Node): string {
  return (node.nodeName.split(":").pop() ?? "").toLowerCase();
}

export function childElements(element: Element, name?: string): Element[] {
  const result: Element[] = [];
  for (let index = 0; index < element.childNodes.length; index += 1) {
    const child = element.childNodes.item(index);
    if (child?.nodeType !== 1) continue;
    if (!name || localName(child) === name.toLowerCase()) {
      result.push(child as Element);
    }
  }
  return result;
}

export function firstChild(element: Element, name: string): Element | null {
  return childElements(element, name)[0] ?? null;
}

export function textOf(element: Element | null): string | null {
  const value = element ? textContentOf(element).trim() : "";
  return value ? value : null;
}

const htmlEntities: Record<string, number> = {
  bull: 0x2022,
  copy: 0xa9,
  hellip: 0x2026,
  ldquo: 0x201c,
  laquo: 0xab,
  lsquo: 0x2018,
  mdash: 0x2014,
  nbsp: 0xa0,
  ndash: 0x2013,
  raquo: 0xbb,
  rdquo: 0x201d,
  rsquo: 0x2019,
  trade: 0x2122,
};

const xmlEntities = new Set(["amp", "apos", "gt", "lt", "quot"]);

export function normalizeHtmlEntities(value: string): string {
  return value.replace(/&([a-z][a-z\d]+);/gi, (entity, name: string) => {
    const normalizedName = name.toLowerCase();
    if (xmlEntities.has(normalizedName)) return entity;
    return htmlEntities[normalizedName]
      ? `&#${htmlEntities[normalizedName]};`
      : entity;
  });
}

function decodeCdataEntities(value: string): string {
  return value.replace(
    /&(#x[\da-f]+|#\d+|[a-z][a-z\d]+);/gi,
    (entity, name: string) => {
      if (name.startsWith("#x")) {
        const codePoint = Number.parseInt(name.slice(2), 16);
        return isValidXmlCodePoint(codePoint)
          ? String.fromCodePoint(codePoint)
          : entity;
      }
      if (name.startsWith("#")) {
        const codePoint = Number.parseInt(name.slice(1), 10);
        return isValidXmlCodePoint(codePoint)
          ? String.fromCodePoint(codePoint)
          : entity;
      }
      const normalizedName = name.toLowerCase();
      if (normalizedName === "amp") return "&";
      if (xmlEntities.has(normalizedName)) return entity;
      const codePoint = htmlEntities[normalizedName];
      return codePoint ? String.fromCodePoint(codePoint) : entity;
    },
  );
}

export function isValidXmlCodePoint(codePoint: number): boolean {
  return (
    codePoint === 0x9 ||
    codePoint === 0xa ||
    codePoint === 0xd ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

export function childText(element: Element, name: string): string | null {
  return textOf(firstChild(element, name));
}

export function attributeOf(
  element: Element | null,
  name: string,
): string | null {
  if (!element?.attributes) return null;
  for (let index = 0; index < element.attributes.length; index += 1) {
    const attribute = element.attributes.item(index);
    if (
      (attribute?.name.split(":").pop() ?? "").toLowerCase() ===
      name.toLowerCase()
    ) {
      const value = attribute?.value.trim() ?? "";
      return value || null;
    }
  }
  return null;
}

export function innerXml(element: Element | null): string | null {
  if (!element || element.childNodes.length === 0) return null;
  const serializer = new XMLSerializer();
  let value = "";
  for (let index = 0; index < element.childNodes.length; index += 1) {
    const child = element.childNodes.item(index);
    if (child) value += serializer.serializeToString(child);
  }
  return value.trim() || null;
}

export function htmlContentOf(element: Element | null): string | null {
  if (!element) return null;
  const content = textContentOf(element).trim() || null;
  return attributeOf(element, "type") === "html"
    ? content
    : content?.startsWith("<") || content?.match(/<\/?[a-z][^>]*>/i)
      ? content
      : innerXml(element);
}

function textContentOf(element: Element): string {
  let value = "";
  for (let index = 0; index < element.childNodes.length; index += 1) {
    const child = element.childNodes.item(index);
    if (!child) continue;
    if (child.nodeType === 4) {
      value += decodeCdataEntities(child.nodeValue ?? "");
    } else if (child.nodeType === 1) {
      value += textContentOf(child as Element);
    } else {
      value += child.nodeValue ?? "";
    }
  }
  return value;
}

export function richHtmlContentOf(element: Element | null): string | null {
  if (!element) return null;
  const text = textContentOf(element).trim();
  const hasMarkup =
    Array.from(element.childNodes).some((child) => child.nodeType === 4) ||
    childElements(element).length > 0 ||
    /<\/?[a-z][^>]*>/i.test(text);
  return hasMarkup ? htmlContentOf(element) : null;
}

export function resolveUrl(
  value: string | null,
  sourceUrl?: string,
): string | null {
  if (!value) return null;
  try {
    return new URL(value, sourceUrl).toString();
  } catch {
    return null;
  }
}

export function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const normalized = value.trim();
  const timezoneLessIso =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
  const normalizedValue = timezoneLessIso.test(normalized)
    ? `${normalized}Z`
    : /^\d{4}-\d{2}-\d{2}$/.test(normalized)
      ? `${normalized}T00:00:00Z`
      : /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/.test(
            normalized,
          )
        ? `${normalized.replace(" ", "T")}Z`
        : normalized.replace(
            /^(\d{4})[/.](\d{2})[/.](\d{2})(?:\s+(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?$/,
            (_, year: string, month: string, day: string, time?: string) =>
              `${year}-${month}-${day}T${time ?? "00:00:00"}Z`,
          );
  const timezoneOffsets: Record<string, string> = {
    CDT: "-0500",
    CST: "-0600",
    EDT: "-0400",
    EST: "-0500",
    MDT: "-0600",
    MST: "-0700",
    PDT: "-0700",
    PST: "-0800",
  };
  const dateWithNumericTimezone = normalizedValue.replace(
    /\s+(CDT|CST|EDT|EST|MDT|MST|PDT|PST)$/i,
    (_, timezone: string) => ` ${timezoneOffsets[timezone.toUpperCase()]}`,
  );
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2}|\b(?:UTC|GMT)\b)$/i.test(
    dateWithNumericTimezone,
  );
  const dateValue =
    /^(?:[A-Za-z]+,?\s+)?\d{1,2}\s+[A-Za-z]{3}\s+\d{4}\s+\d{2}:\d{2}(?::\d{2})?(?:\s+(?:[+-]\d{4}|[+-]\d{2}:\d{2}|[A-Za-z]{2,5}))?$/.test(
      dateWithNumericTimezone,
    ) && !hasTimezone
      ? `${dateWithNumericTimezone} UTC`
      : dateWithNumericTimezone;
  const calendar = calendarComponents(dateValue);
  if (calendar && calendar.day > daysInMonth(calendar.year, calendar.month)) {
    return null;
  }
  const date = new Date(dateValue);
  return Number.isNaN(date.valueOf()) ? null : date;
}

function calendarComponents(
  value: string,
): { year: number; month: number; day: number } | null {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return {
      year: Number(iso[1]),
      month: Number(iso[2]),
      day: Number(iso[3]),
    };
  }
  const rfc = value.match(
    /^(?:[A-Za-z]{3},?\s+)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s/,
  );
  if (!rfc) return null;
  const month = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ].indexOf(rfc[2]?.toLowerCase() ?? "");
  return month < 0
    ? null
    : { year: Number(rfc[3]), month: month + 1, day: Number(rfc[1]) };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function fingerprint(...values: Array<string | null>): string {
  return createHash("sha256")
    .update(values.map((value) => value?.trim() ?? "").join("\u001f"))
    .digest("hex");
}

export function createItemFingerprint(
  title: string,
  summary: string | null,
  publishedAt: Date | null,
): string {
  return fingerprint(
    normalizePlainTextSummary(title),
    normalizePlainTextSummary(summary),
    publishedAt?.toISOString() ?? null,
  );
}

export function createLegacyItemFingerprint(
  title: string,
  summary: string | null,
  contentHtml: string | null,
): string {
  return fingerprint(title, summary, contentHtml);
}

export function firstNonEmpty(...values: Array<string | null>): string | null {
  return values.find((value) => value !== null && value.trim() !== "") ?? null;
}

export function atomLink(
  element: Element,
  rel: string,
  sourceUrl?: string,
): string | null {
  const links = childElements(element, "link");
  const match =
    links.find((link) => (attributeOf(link, "rel") ?? "alternate") === rel) ??
    (rel === "alternate"
      ? links.find((link) => attributeOf(link, "rel") === null)
      : undefined);
  return resolveUrl(
    attributeOf(match ?? null, "href") ?? textOf(match ?? null),
    sourceUrl,
  );
}
