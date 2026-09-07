import { type SQL, sql } from "drizzle-orm";

import {
  HIGHLIGHT_START,
  HIGHLIGHT_STOP,
  SEARCH_CONFIG,
  type SearchTerms,
  toPrefixTsQuery,
} from "./item-search";
import type { feedItem } from "./schema";

/**
 * The SQL half of full-text search, shared by every surface that queries the index:
 * the search destination, and the saved list's search-within-bookmarks filter.
 */

type SearchableColumn = typeof feedItem.title | typeof feedItem.summary;

/**
 * The tsquery for typed text, or null when there is nothing to match. Composed from
 * a committed part and an optional prefix term; `to_tsquery` raises on an empty
 * lexeme, so an absent prefix is omitted rather than passed as an empty string.
 */
export function buildSearchQuerySql(terms: SearchTerms) {
  const committed = terms.committed
    ? sql`websearch_to_tsquery(${SEARCH_CONFIG}::regconfig, ${terms.committed})`
    : null;
  const prefix = terms.prefix
    ? sql`to_tsquery(${SEARCH_CONFIG}::regconfig, ${toPrefixTsQuery(terms.prefix)})`
    : null;

  if (committed && prefix) return sql`(${committed} && ${prefix})`;
  return committed ?? prefix;
}

/**
 * Text prepared for ts_headline: sentinels stripped so feed content cannot forge a
 * highlight, then the same tag and entity normalization the list applies client-side,
 * so the browser only has to split on sentinels.
 */
export function buildHighlightSource(column: SearchableColumn) {
  const withoutSentinels = sql`replace(replace(coalesce(${column}, ''), ${HIGHLIGHT_START}, ''), ${HIGHLIGHT_STOP}, '')`;
  const withoutTags = sql`regexp_replace(${withoutSentinels}, '<[^>]*>', ' ', 'g')`;
  const decoded = sql`replace(replace(replace(replace(${withoutTags}, '&nbsp;', ' '), '&amp;', '&'), '&lt;', '<'), '&gt;', '>')`;
  return sql`btrim(regexp_replace(${decoded}, '\\s+', ' ', 'g'))`;
}

/** Text long enough that a reader needs the excerpt centred on the match. */
const FRAGMENT_THRESHOLD = 400;

function headlineOptions(options: string) {
  return `StartSel=${HIGHLIGHT_START}, StopSel=${HIGHLIGHT_STOP}, ${options}`;
}

/** The whole value with every match delimited. */
export function buildWholeHeadline(source: SQL, query: SQL) {
  return sql<string>`ts_headline(${SEARCH_CONFIG}::regconfig, ${source}, ${query}, ${headlineOptions("HighlightAll=true")})`;
}

/**
 * A value with its matches delimited. Short text is returned whole, because
 * fragmenting trims words off either end and a complete sentence reads better.
 * Long text is reduced to one window around the match, so a term buried deep in a
 * description is still visible, and it opens with an ellipsis to show it was cut.
 */
export function buildExcerptHeadline(column: SearchableColumn, query: SQL) {
  const source = buildHighlightSource(column);
  const fragment = sql<string>`'…' || ts_headline(${SEARCH_CONFIG}::regconfig, ${source}, ${query}, ${headlineOptions("MaxWords=45, MinWords=25, MaxFragments=1")})`;
  return sql<string>`case when length(${source}) > ${FRAGMENT_THRESHOLD} then ${fragment} else ${buildWholeHeadline(source, query)} end`;
}

/**
 * The plain text a row shows when no search term is active, normalized in SQL so the
 * saved list renders one shape whether or not the reader is searching.
 */
export function buildPlainText(column: SearchableColumn) {
  return sql<string>`${buildHighlightSource(column)}`;
}
