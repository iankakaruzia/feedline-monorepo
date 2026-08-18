import { createHash } from "node:crypto";

import { XMLSerializer } from "@xmldom/xmldom";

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
  const value = decodeEntities(element?.textContent?.trim() ?? "");
  return value ? value : null;
}

function decodeEntities(value: string): string {
  const namedEntities: Record<string, string> = {
    amp: "&",
    apos: "'",
    bull: "•",
    copy: "©",
    gt: ">",
    hellip: "…",
    ldquo: "“",
    laquo: "«",
    lsquo: "‘",
    lt: "<",
    mdash: "—",
    nbsp: "\u00a0",
    ndash: "–",
    quot: '"',
    raquo: "»",
    rdquo: "”",
    rsquo: "’",
    trade: "™",
  };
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
      return namedEntities[name.toLowerCase()] ?? entity;
    },
  );
}

function isValidXmlCodePoint(codePoint: number): boolean {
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
  const text = element.textContent?.trim() || null;
  const decodedText = text ? decodeEntities(text) : null;
  const hasCdata = Array.from(element.childNodes).some(
    (child) => child.nodeType === 4,
  );
  return attributeOf(element, "type") === "html"
    ? decodedText
    : hasCdata
      ? text
      : decodedText?.startsWith("<") || decodedText?.match(/<\/?[a-z][^>]*>/i)
        ? decodedText
        : innerXml(element);
}

export function richHtmlContentOf(element: Element | null): string | null {
  if (!element) return null;
  const text = decodeEntities(element.textContent?.trim() ?? "");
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
            /^(\d{4})\/(\d{2})\/(\d{2})(?:\s+(\d{2}:\d{2}(?::\d{2})?))?$/,
            (_, year: string, month: string, day: string, time?: string) =>
              `${year}-${month}-${day}T${time ?? "00:00:00"}Z`,
          );
  const dateValue =
    /^(?:[A-Za-z]{3},?\s+)?\d{1,2}\s+[A-Za-z]{3}\s+\d{4}\s+\d{2}:\d{2}(?::\d{2})?$/.test(
      normalizedValue,
    )
      ? `${normalizedValue} UTC`
      : normalizedValue;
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
