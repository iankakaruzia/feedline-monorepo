import sanitizeHtml from "sanitize-html";

export type NormalizeContentOptions = {
  baseUrl?: string;
};

const allowedTags = [
  "address",
  "a",
  "article",
  "aside",
  "blockquote",
  "br",
  "code",
  "dd",
  "del",
  "details",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "kbd",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
  "var",
];

const allowedAttributes: Record<string, string[]> = {
  a: ["href", "name", "title"],
  img: ["alt", "height", "loading", "src", "title", "width"],
  details: ["open"],
  ol: ["start", "reversed", "type"],
  td: ["colspan", "rowspan", "headers"],
  th: ["colspan", "rowspan", "headers", "scope"],
};

const chromeTokens = [
  "ad",
  "advert",
  "advertisement",
  "comments",
  "footer",
  "menu",
  "nav",
  "navigation",
  "newsletter",
  "promo",
  "promotion",
  "share",
  "social",
  "sponsor",
  "subscribe",
  "tracking",
];

const chromeTokenPattern = new RegExp(
  `(?:^|[-_ ])(?:${chromeTokens.join("|")})(?:$|[-_ ])`,
  "i",
);

export function normalizeHtmlContent(
  value: string | null,
  options: NormalizeContentOptions = {},
): string | null {
  if (!value?.trim()) return null;

  const result = sanitizeHtml(
    `<div>${rewriteResourceUrls(value, options.baseUrl)}</div>`,
    {
      allowedTags,
      allowedAttributes,
      // URL schemes are checked after relative URLs are resolved below.
      allowedSchemes: ["http", "https", "mailto"],
      allowedSchemesByTag: {
        a: ["http", "https", "mailto"],
        img: ["http", "https"],
      },
      allowProtocolRelative: false,
      enforceHtmlBoundary: false,
      disallowedTagsMode: "completelyDiscard",
      exclusiveFilter: (frame) => {
        if (frame.tag === "img") {
          const width = Number(frame.attribs.width);
          const height = Number(frame.attribs.height);
          const source = frame.attribs.src ?? "";
          if (
            (width > 0 && width <= 2) ||
            (height > 0 && height <= 2) ||
            /(?:pixel|beacon|tracker|tracking|spacer|clear\.gif)/i.test(source)
          ) {
            return true;
          }
        }
        const marker = `${frame.attribs.id ?? ""} ${frame.attribs.class ?? ""}`;
        return chromeTokenPattern.test(marker.replace(/[.]/g, " "));
      },
      transformTags: {
        img: (_tagName, attributes) => ({
          tagName: "img",
          attribs: {
            ...attributes,
            alt: attributes.alt ?? "",
            width: attributes.width ?? "640",
            height: attributes.height ?? "360",
            loading: attributes.loading ?? "lazy",
          },
        }),
      },
    },
  )
    .replace(/^<div>([\s\S]*)<\/div>$/, "$1")
    .trim();

  return result || null;
}

export function normalizePlainTextSummary(value: string | null): string | null {
  if (!value?.trim()) return null;

  const result = sanitizeHtml(value, {
    allowedTags: [],
    allowedAttributes: false,
    disallowedTagsMode: "discard",
  })
    .replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]+);/gi, (entity, name: string) =>
      decodeEntity(entity, name),
    )
    .replace(/\s+/g, " ")
    .trim();

  return result || null;
}

const namedEntities: Record<string, string> = {
  amp: "&",
  apos: "'",
  bull: "•",
  copy: "©",
  hellip: "…",
  laquo: "«",
  ldquo: "“",
  lsquo: "‘",
  mdash: "—",
  nbsp: " ",
  ndash: "–",
  not: "¬",
  quot: '"',
  raquo: "»",
  rdquo: "”",
  rsquo: "’",
  trade: "™",
};

function decodeEntity(entity: string, name: string): string {
  if (name.startsWith("#x")) {
    const value = Number.parseInt(name.slice(2), 16);
    return Number.isNaN(value) ? entity : String.fromCodePoint(value);
  }
  if (name.startsWith("#")) {
    const value = Number.parseInt(name.slice(1), 10);
    return Number.isNaN(value) ? entity : String.fromCodePoint(value);
  }
  return namedEntities[name.toLowerCase()] ?? entity;
}

function rewriteResourceUrls(
  value: string,
  baseUrl: string | undefined,
): string {
  return value.replace(
    /\b(href|src)\s*=\s*(?:(['"])(.*?)\2|([^\s'"<>`]+))/gi,
    (
      _attribute,
      name: "href" | "src",
      quote: string | undefined,
      quotedResource: string | undefined,
      unquotedResource: string | undefined,
    ) => {
      const resource = quotedResource ?? unquotedResource ?? "";
      if (/^[\\/]{2}/.test(resource)) return "";

      try {
        const url = new URL(resource, baseUrl);
        const allowedProtocols =
          name.toLowerCase() === "src"
            ? ["http:", "https:"]
            : ["http:", "https:", "mailto:"];
        return allowedProtocols.includes(url.protocol)
          ? `${name}=${quote ?? ""}${url.toString()}${quote ?? ""}`
          : "";
      } catch {
        return "";
      }
    },
  );
}
