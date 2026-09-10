import { createHash } from "node:crypto";

import { z } from "zod";

import {
  AMBIGUOUS_DESTINATION_MESSAGE,
  destinationFields,
  hasAtMostOneDestination,
  ITEM_PAGE_SIZE,
} from "./item-pagination";

/** Text search configuration installed by migration 0012. */
export const SEARCH_CONFIG = "public.feedline_search";

/**
 * Delimiters ts_headline wraps matched terms in. They are control characters that
 * cannot occur in readable feed text, and they are stripped from the source before
 * highlighting, so a feed can never forge one. The client splits on them and renders
 * `<mark>` elements — the markup never crosses the wire, so nothing is ever injected
 * as HTML. `apps/web/src/lib/search-highlight.ts` holds the matching pair; the web
 * app cannot import this package without pulling the database driver into its bundle.
 */
export const HIGHLIGHT_START = "\u0002";
export const HIGHLIGHT_STOP = "\u0003";

/** Longest query accepted, so a pasted document cannot become a tsquery. */
export const MAX_SEARCH_QUERY_LENGTH = 256;

/**
 * How deep a reader may page into one result set. Relevance rank depends on the
 * query and cannot be indexed, so results are ordered in memory; bounding the set
 * is what keeps that affordable.
 */
export const SEARCH_RESULT_WINDOW = 500;

const MAX_SEARCH_PAGE_SIZE = 100;

/**
 * Characters PostgreSQL accepts inside a quoted tsquery lexeme without escaping.
 * A hyphen may join words but never lead, because a leading hyphen is negation.
 */
const LEXEME_PATTERN = /^[\p{L}\p{N}_][\p{L}\p{N}_-]*$/u;

/** Trailing words that websearch_to_tsquery reads as operators, not search terms. */
const OPERATOR_WORDS = new Set(["or", "and", "not"]);

/**
 * Any character a lexeme could be built from. Text without one cannot match, so the
 * query is answered without asking the database. Text with one still might not match
 * — only PostgreSQL knows its stop words — so this only ever rules a query out.
 */
const LEXEME_CHARACTER = /[\p{L}\p{N}]/u;

type SearchSort = "relevance" | "newest";

export const searchItemsInputSchema = z
  .object({
    query: z.string().trim().min(1).max(MAX_SEARCH_QUERY_LENGTH),
    cursor: z.string().min(1).nullish(),
    ...destinationFields,
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    sort: z.enum(["relevance", "newest"]).default("relevance"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_SEARCH_PAGE_SIZE)
      .default(ITEM_PAGE_SIZE),
    // Sent by TanStack Query's infinite queries; search only pages forward.
    direction: z.literal("forward").optional(),
  })
  .strict()
  .refine(hasAtMostOneDestination, { message: AMBIGUOUS_DESTINATION_MESSAGE })
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: "Choose an end date on or after the start date",
  });

const searchCursorSchema = z
  .object({
    offset: z.number().int().min(0).max(SEARCH_RESULT_WINDOW),
    fingerprint: z.string().min(1),
  })
  .strict();

type SearchCursor = z.infer<typeof searchCursorSchema>;

export type SearchTerms = {
  /** Passed to websearch_to_tsquery: phrases, `or`, and `-negation` all work here. */
  committed: string;
  /** The word still being typed, matched by prefix. Empty when there is none. */
  prefix: string;
};

/**
 * Splits typed text into a committed part and a trailing partial word.
 *
 * Searching only on whole tokens would leave `postg` matching nothing until the
 * reader finishes the word, so the last token becomes a prefix term — but only when
 * doing so cannot change what the reader asked for. A token is left committed when
 * it is negated, is an operator word, sits inside an unterminated quote, or contains
 * anything that is not valid in a tsquery lexeme.
 */
export function buildSearchTerms(raw: string): SearchTerms {
  const capped = raw.trim().slice(0, MAX_SEARCH_QUERY_LENGTH);
  if (!LEXEME_CHARACTER.test(capped)) return { committed: "", prefix: "" };

  const endsMidWord = !/\s$/u.test(raw.slice(0, MAX_SEARCH_QUERY_LENGTH));
  const quotesBalanced = (capped.match(/"/gu) ?? []).length % 2 === 0;
  if (!endsMidWord || !quotesBalanced) return { committed: capped, prefix: "" };

  const lastSpace = capped.search(/\s\S*$/u);
  const candidate = lastSpace === -1 ? capped : capped.slice(lastSpace + 1);
  if (
    !LEXEME_PATTERN.test(candidate) ||
    OPERATOR_WORDS.has(candidate.toLowerCase())
  ) {
    return { committed: capped, prefix: "" };
  }

  return {
    committed: lastSpace === -1 ? "" : capped.slice(0, lastSpace).trim(),
    prefix: candidate,
  };
}

/**
 * A tsquery literal for the partial word, quoted so the lexeme is taken verbatim.
 * `buildSearchTerms` has already restricted the token to characters that need no
 * escaping, so the constructed literal cannot be a syntax error.
 */
export function toPrefixTsQuery(prefix: string) {
  return `'${prefix}':*`;
}

type SearchScope = {
  query: string;
  sort: SearchSort;
  feedId?: string;
  categoryId?: string;
  uncategorized?: true;
  from?: string;
  to?: string;
};

/**
 * Identifies the result set a cursor belongs to, so an offset can never be replayed
 * against a different query or filter.
 */
export function fingerprintSearchScope(scope: SearchScope) {
  const canonical = JSON.stringify([
    scope.query.trim().toLowerCase(),
    scope.sort,
    scope.feedId ?? null,
    scope.categoryId ?? null,
    scope.uncategorized ?? false,
    scope.from ?? null,
    scope.to ?? null,
  ]);
  return createHash("sha256")
    .update(canonical)
    .digest("base64url")
    .slice(0, 22);
}

export function encodeSearchCursor(cursor: SearchCursor) {
  return Buffer.from(JSON.stringify(cursor), "utf8")
    .toString("base64url")
    .replace(/=+$/u, "");
}

export function decodeSearchCursor(
  value: string,
  expectedFingerprint: string,
): SearchCursor {
  let cursor: SearchCursor;
  try {
    const decoded = Buffer.from(value, "base64url").toString("utf8");
    cursor = searchCursorSchema.parse(JSON.parse(decoded) as unknown);
  } catch {
    throw new Error("Invalid search cursor");
  }

  if (cursor.fingerprint !== expectedFingerprint) {
    throw new Error("Invalid search cursor");
  }
  return cursor;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Turns inclusive calendar dates into the half-open instant range the query uses.
 * The reader's end date covers the whole day, so it advances to the next midnight.
 */
export function resolveSearchRange({
  from,
  to,
}: {
  from?: string;
  to?: string;
}) {
  return {
    from: from ? new Date(`${from}T00:00:00.000Z`) : null,
    toExclusive: to
      ? new Date(new Date(`${to}T00:00:00.000Z`).getTime() + DAY_MS)
      : null,
  };
}
