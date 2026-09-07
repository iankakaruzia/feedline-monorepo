# PER-53 OPML Import Design

This document records the design for [PER-53](https://linear.app/ikro-personal/issue/PER-53/import-opml-with-preview-duplicate-handling-and-reporting). It consumes the persistence contract in [PER-29](./../../database/per-29-deduplication-and-upserts.md) and adds no new persistence rules. Export is [PER-54](https://linear.app/ikro-personal/issue/PER-54/export-subscriptions-to-opml-with-category-structure) and is out of scope.

## Goal

A reader arriving from another RSS reader can bring their subscriptions across without committing to them blind: see what the file contains, see what collides with what they already have, choose what to take, and receive an accurate account of what happened.

## Layers

| Layer | Module | Responsibility |
| --- | --- | --- |
| Parse | `packages/feed-ingestion/src/parse-opml.ts` | Pure. String in, normalized entries out. No network, no database. |
| Classify | `packages/api/src/opml-import.ts` | Pure. Labels entries against existing subscriptions and earlier entries; runs the import pool. |
| Transport | `packages/api/src/routers/opml.ts` | Two `registeredProcedure` mutations: `preview` and `importChunk`. Holds no state between calls. |
| Present | `apps/web/src/routes/_auth/feeds/import.tsx` | Three steps: choose, review, report. Drives the chunk loop. |

The bounds shared by all four live in `packages/feed-ingestion/src/opml-limits.ts`, a module with no imports — the browser reads `OPML_MAX_BYTES` from it, and importing them from the parser instead would pull `node:crypto` into the client bundle and break the route.

## Decisions

### Nearest enclosing outline wins

OPML nests arbitrarily; a Feedline subscription has one category. The nearest enclosing outline supplies it, so `Nested Category > Subcategory > feed` yields `Subcategory` and a body-level feed yields Uncategorized.

The alternatives were the outermost ancestor, which merges genuinely distinct subcategories into one bucket, and a joined path, which loses nothing but produces `Nested Category / Subcategory` in a sidebar column sized for one word. Nearest-ancestor keeps the label the file's author actually attached to that feed.

`type` is never consulted — an outline is a feed when it has an `xmlUrl` under any capitalization, because real exports omit `type` and vary the attribute case.

### Validation happens on commit

Preview is pure parsing and returns immediately. The live fetch — 10 seconds of timeout per feed — runs only when the reader confirms.

Validating during preview would resolve real titles and surface dead feeds a step earlier, at the cost of 10-30 seconds before the review screen appears for a typical file, and of discarding that work whenever the reader cancels or deselects. The review step is the one that needs attention, so it is the one that must not wait. A dead feed surfaces in the report instead.

Duplicate detection needs no network: repeats within the file come from the parse, and existing subscriptions from a single `feed.canonical_url` lookup.

### The commit is chunked, client-driven

The browser posts four entries per request and accumulates outcomes. This bounds every request (the hosting profile is Render Free), makes the progress bar reflect real completions, and keeps the server free of job state. The entry list lives in the browser; each chunk re-resolves its categories idempotently.

The alternative, one request covering every feed, would run up to ~70 seconds for a 20-feed file in the worst case and give the reader nothing to watch.

### Concurrency is origin-aware

`FeedFetchGateway` refuses rather than queues once `FEED_FETCH_GLOBAL_CONCURRENCY` (4) or `FEED_FETCH_ORIGIN_CONCURRENCY` (1) is exhausted, answering `rate_limited`. A naive fan-out would therefore report healthy feeds as failures.

`runOpmlImport` groups entries by origin into sequential queues and walks them with a pool of three, so two feeds from one origin never fly together and the background refresh job keeps a slot. A refusal is retried once; a persistent one is reported as `rate-limited`, distinct from a dead feed, because "we could not check this" and "this is gone" are different answers.

This also makes a file containing the same URL twice deterministic: identical URLs share an origin, so they are serialized and the second reliably reports `duplicate`.

### The report vocabulary

- `added` — the subscription did not exist.
- `duplicate` — it did. Reachable even for an entry preview called new, since a permanent redirect can canonicalize two spellings onto one canonical feed.
- `failed` — carries `SubscriptionError`'s already user-facing message, so the reader sees "The feed URL could not be found." and never a stack trace.
- `rate-limited` — the gateway was busy twice.

## Reused, not rebuilt

- `createSubscriptionService().subscribe()` performs the fetch, parse, and upsert. It gained one optional `categoryId`, forwarded to `feedRepository.upsertFeed`, which already accepted it; this avoids a second round trip per feed to assign a category.
- `feedRepository.upsertFeed` supplies the entire duplicate story via `subscriptionCreated`, backed by the unique `feed.canonical_url` and `subscription (owner_id, feed_id)`.
- `categoryRepository.resolveCategoriesByName` is new but composed from the existing `lockPreference`, `reindexCategories`, and `incrementRevision`, so imported categories obey `category_owner_position_unique` and the client's optimistic-concurrency `revision` the same way a hand-created one does. It bumps the revision only when it actually creates, so a re-import is a no-op for the client's cache.
- `attributeOf`, `childElements`, `localName`, and `normalizeHtmlEntities` from `xml.ts` do the OPML reading; `normalizeCanonicalUrl` does the URL policy.

## Accessibility

A real, visually hidden `<input type="file">` behind a `<label>`, so keyboard selection works and Playwright can drive it. Focus moves to each step's heading as the page's content is replaced. Progress is a `<progress>` element plus a polite live region announcing completions. Every checkbox is labeled with the feed or category it controls, and duplicate status pairs an icon with text rather than relying on color.

## Verification

- `packages/feed-ingestion/src/parse-opml.test.ts` — the parsing rules, the malformed and oversized cases, and the real `data/sample-feeds.opml` shape.
- `packages/api/src/opml-import.test.ts` — classification, origin serialization, pool width, retry-once.
- `apps/web/src/lib/opml-import.test.ts` — selection, chunking, report aggregation.
- `packages/db/src/opml-import-repository.integration.test.ts` — owner scoping and category creation against Postgres.
- `packages/api/src/routers/opml.integration.test.ts` — the whole flow, including the acceptance criterion asserted against the supplied file: **19 added, 5 duplicates, 1 dead feed**.
- `e2e/opml-import.spec.ts` — file selection, grouped preview, selection behavior, the report, and the guest notice.
