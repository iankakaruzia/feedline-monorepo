# PER-52 Indexed Full-Text Search And Filters Design

## Outcome

Readers find relevant content across every stored feed from a dedicated search destination. Titles and descriptions are searched through a PostgreSQL GIN index, matching terms are marked without rendering untrusted HTML, and results narrow by feed, category, or date range. Guests and signed-in readers use the same code path, scoped to their own subscriptions.

## Starting point

PER-24 anticipated this feature and left `feed_item.search_document` in place: a stored generated `tsvector` over `to_tsvector('simple', title || ' ' || summary)` with the GIN index `feed_item_search_idx`. No application code reads it; the only queries live in `packages/db/src/migrations.integration.test.ts`.

The `simple` configuration is insufficient for the acceptance criteria. It folds case but not diacritics, so `cafe` cannot find `café`, and it does no stemming, so `indexing` cannot find `index`. Title and summary also carry equal weight, so a passing mention in a long summary ranks with a headline match.

## Text search configuration

A new configuration replaces `simple`:

```sql
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE TEXT SEARCH CONFIGURATION public.feedline_search ( COPY = english );
ALTER TEXT SEARCH CONFIGURATION public.feedline_search
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, english_stem;
```

`feed_item.search_document` is replaced by `feed_item.search_vector`, weighted so title matches outrank summary matches under `ts_rank_cd`'s default weights:

```sql
setweight(to_tsvector('public.feedline_search', coalesce(title, '')), 'A') ||
setweight(to_tsvector('public.feedline_search', coalesce(summary, '')), 'B')
```

`setweight`, `tsvector` concatenation, and `to_tsvector(regconfig, text)` are all `IMMUTABLE`, which is what allows this to remain a stored generated column rather than trigger-maintained state.

The replacement is a single `ALTER TABLE` that drops the old column and index and adds the new column, rather than a full expand/contract cycle, because no application code reads the old column. The GIN index on the new column ships through the established non-transactional rollout: a marker migration with no executable DDL, plus `pnpm db:concurrent-indexes` creating `feed_item_search_vector_idx` with `CREATE INDEX CONCURRENTLY` and asserting `indisvalid` and the exact `pg_get_indexdef` afterwards.

`.github/workflows/ci.yml` runs `pnpm db:migrate` but has never run `pnpm db:concurrent-indexes`, so no concurrently-built index exists in CI today. The integration job gains that step so query-plan verification has real indexes to exercise.

## Query contract

```ts
type SearchItemsInput = {
  query: string;                        // 1..256 characters after trimming
  cursor?: string | null;
  feedId?: string;                      // mutually exclusive with categoryId
  categoryId?: string;
  from?: string;                        // inclusive ISO date
  to?: string;                          // inclusive ISO date
  sort?: "relevance" | "newest";        // defaults to relevance
  limit?: number;                       // defaults to 25, max 100
};

type SearchItemsPage = {
  items: Array<{
    id: string;
    feedId: string;
    title: string;                      // plain text, for attributes and fallbacks
    titleHighlight: string;             // sentinel-delimited
    summaryHighlight: string;           // sentinel-delimited
    itemUrl: string | null;
    publishedAt: Date | null;
    receivedAt: Date;
    sourceTitle: string;
    iconUrl: string | null;
    hasContent: boolean;
    isRead: boolean;
  }>;
  nextCursor: string | null;
  totalCount: number;
  truncated: boolean;
};
```

Feed and category stay mutually exclusive, matching `itemPageInputSchema`, which lets the search query reuse `buildItemScopePredicate` unchanged. Date filtering compares `coalesce(published_at, received_at)` so items without a publication date are not silently excluded; `to` is inclusive to the reader and applied as an exclusive next-day bound.

## Turning typed text into a tsquery

Results appear as the reader types, so the trailing partial token has to match by prefix — `websearch_to_tsquery` alone would leave `postg` matching nothing until the word is complete.

`buildSearchTsQuery` splits the trimmed input into a committed part and a trailing partial token. The token is treated as partial only when the input does not end in whitespace and is not inside a quoted phrase. The committed part becomes `websearch_to_tsquery`, which absorbs quoted phrases, `or`, and `-negation` and never raises on malformed input. The trailing token is sanitized to letters, digits, underscores, and hyphens and becomes `to_tsquery` over `'token':*`; sanitizing rather than escaping means the constructed tsquery string cannot be a syntax error. The two combine with the `&&` tsquery operator, and either side may be empty.

A query that reduces to zero nodes — punctuation only, for example — returns the no-results shape without a database round trip.

## Pagination

Relevance rank depends on the query and cannot be indexed, so keyset pagination offers nothing here. The match set is bounded by a 500-result window, and search pages by offset inside the same opaque base64url cursor envelope the item list uses, so `nextCursor` on the wire is indistinguishable from `ingestion.items`.

```ts
type SearchCursor = {
  offset: number;
  fingerprint: string;   // hash of normalized query, filters, and sort
};
```

A mismatched fingerprint raises `Invalid search cursor`, giving the same guarantee against stale cursors that `cursorMatchesDestination` gives the item list. A companion count query bounded to the window plus one returns `totalCount` and `truncated` without counting an unbounded set.

## Ordering

| Sort | Order |
| --- | --- |
| `relevance` (default) | `ts_rank_cd(search_vector, query, 32) DESC, coalesce(published_at, received_at) DESC, id DESC` |
| `newest` | `coalesce(published_at, received_at) DESC, id DESC` |

Normalization `32` bounds rank to the `0..1` range, keeping it stable and comparable across pages.

## Highlighting

Highlighting is produced by `ts_headline` in the page query and rendered as React elements. The delimiters are the control characters `STX` and `ETX`, which are stripped from the source text before `ts_headline` runs so feed content can never forge a highlight. The tag and entity normalization that `getExcerpt` performs client-side moves into SQL, so the client splits on delimiters and does nothing else to the text.

The title is highlighted whole; the summary is reduced to a single fragment centred on the match, so a term buried deep in a long description still appears in context. `ts_headline` re-parses each document it touches, so it runs only over the page's rows and never over the count query.

The client never uses `dangerouslySetInnerHTML`. `splitHighlight` returns plain segments and matched segments, and matched segments render as `<mark>`.

## Scope and authorization

Every search query joins `subscription` before `feed_item` and filters on `subscription.owner_id`, reusing `buildItemScopePredicate`. Guests are Better Auth anonymous `user` rows, so `protectedProcedure` and `ctx.ownerId` cover both audiences with no branch. A reader can only ever match items from feeds they subscribe to.

## Search surface

`/search` is a sibling route under `_auth`, not a child of `/dashboard`. `_auth/route.tsx` already wraps children in `AppShell`, so the route inherits the header and sidebar while staying clear of the dashboard's split-pane layout, which owns its own `category` and `feed` params and would otherwise render a second item list beside the results.

All search state lives in validated TanStack Router search params: `q`, `feed`, `category`, `date`, `from`, `to`, and `sort`. A search is therefore shareable, and browser history behaves. Typing navigates with `replace` so history is not flooded; committing with Enter adds a normal entry. Date presets keep their key in the URL so the menu can show the current selection, and resolve to absolute bounds before reaching the server.

Results reuse the existing feed item row, source title, and relative date helpers, so a search result carries the same source and date context as the item list. Loading uses skeletons shaped like real rows. The idle state invites a query; the no-results state names the query, suggests checking spelling and trying fewer or different words, and, when filters are active, says which are on and offers to clear them.

Filter controls are built from primitives the shared package already has — the Base UI menu, input, and empty-state components. The feed menu carries its own filter input because a reader may have a hundred feeds. The date control offers four presets plus a custom range built from native date inputs, so no calendar dependency is added.

`/` focuses the search field. The predicate that decides this is a pure function: the key must be `/`, no modifier may be held, the event must not be an IME composition, and the target must not be an input, textarea, select, or contenteditable element. Typing a slash inside any text field therefore still types a slash.

## Testing

- Unit tests cover query construction, cursor encoding and fingerprint mismatch, highlight splitting including unbalanced delimiters, and the `/` predicate.
- Repository integration tests cover owner isolation and guest scope, case and diacritic folding, stemming, HTML tags and entities in summaries, each filter, empty and maximum-length and special-character queries, title-over-summary ranking, both sort orders, offset paging, window truncation, and stale cursors.
- A query-plan test runs `EXPLAIN (ANALYZE, BUFFERS)` against the 10,000-item fixture dataset, confirming the GIN index is used and the search completes inside the 500 ms budget.
- API tests cover argument pass-through, missing session, invalid cursor, and mutually exclusive filters.
- Playwright covers `/` focus and its text-input exemption, typing through to results and the URL, marked terms, each filter, no-results guidance, reload persistence, and the sort toggle.

## Out of scope

Recent-search history, searching `content_html` bodies, trigram or fuzzy fallback for misspellings, split-pane reading of search results, and the command palette, which is PER-48.
