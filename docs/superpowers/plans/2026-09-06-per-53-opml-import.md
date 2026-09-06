# PER-53 — Import OPML with preview, duplicate handling, and reporting

Linear: https://linear.app/ikro-personal/issue/PER-53/import-opml-with-preview-duplicate-handling-and-reporting
Branch: `iankakaruzia/per-53-import-opml-with-preview-duplicate-handling-and-reporting` (git worktree)

## Context

Feedline can add feeds one URL at a time, but a reader arriving from another RSS reader has 20–100 subscriptions and no way to bring them across. PER-53 delivers the import half of OPML support (export is PER-54, separate) so a user can migrate safely: see exactly what a file contains, what collides with what they already have, decide what to take, and get an honest account of what happened.

The hard part is not the XML — it is that OPML in the wild is sloppy. The supplied `data/sample-feeds.opml` deliberately contains a missing `type`, a lowercase `xmlurl`, an outline with nothing but `xmlUrl`, a three-level nested category, four duplicate URLs, and one dead feed. The file must yield **19 unique valid feeds and report one dead feed without crashing**.

Everything the import needs on the write side already exists and is contract-documented in `docs/database/per-29-deduplication-and-upserts.md`, which explicitly names "duplicate OPML entries" as a case the subscription upsert already absorbs. This work adds a parser, a thin import service, and a three-step UI — it adds no new persistence rules.

### Decisions taken

| Decision | Choice |
| --- | --- |
| Category flattening | **Nearest enclosing outline wins.** `Nested Category > Subcategory > feed` → `Subcategory`. Body-level feeds → Uncategorized. |
| When feeds are validated | **On commit only.** Preview is instant and structural; the live fetch runs when the user confirms, with progress. |
| Placement | **Its own route, `/feeds/import`**, reached from a link on `/feeds`. |
| Selection | **Per-row checkboxes**, duplicates pre-unchecked, select-all per category. |
| Access | Registered users only — the mutations are `registeredProcedure`, which already throws `guestReadOnlyError()`. |

## Architecture

Three layers, each independently testable:

1. **`parseOpml`** — pure, in `packages/feed-ingestion`, no network, no DB. String in, normalized entries out.
2. **`opml.preview` / `opml.importChunk`** — two tRPC procedures in a new `packages/api/src/routers/opml.ts`, backed by a service in `packages/api/src/opml-import.ts`. The server holds no import state between calls; the client carries the entry list.
3. **`/feeds/import`** — a three-step React route driving the chunk loop and rendering the report.

The commit runs as a **client-driven chunk loop** rather than one long request: the browser posts batches of 4 entries and accumulates results. That gives a real progress bar, keeps every request short (Render Free is the hosting profile), and needs no server-side job state.

## Step 1 — OPML parser (pure)

**Create:** `packages/feed-ingestion/src/parse-opml.ts`, `parse-opml.test.ts`
**Reuse:** `xml.ts` helpers — `localName`, `childElements`, **`attributeOf`** (already namespace- and case-insensitive, trims, returns `null` for empty), and the `DOMParser` + `FeedParserError` setup pattern from `parse-feed.ts`. Canonicalization via `normalizeCanonicalUrl` from `canonical-url.ts`.

```ts
export type OpmlEntry = {
  title: string | null;      // title ?? text ?? null
  feedUrl: string;           // raw xmlUrl as written
  canonicalUrl: string;      // normalizeCanonicalUrl result
  siteUrl: string | null;    // htmlUrl, canonicalized against canonicalUrl
  categoryName: string | null; // nearest ancestor outline's title/text; null = Uncategorized
};
export type OpmlParseResult = {
  entries: OpmlEntry[];      // document order, invalid-URL outlines excluded
  invalidUrlCount: number;   // outlines with an unusable xmlUrl
};
export function parseOpml(input: string): OpmlParseResult;
```

Rules to implement and cover with tests:

- Walk `opml > body` recursively. An outline is a **feed** if any attribute named `xmlurl` case-insensitively holds a non-empty value — `type` is never required and never consulted. Otherwise it is a **container**, and its `title ?? text` becomes the category name for its descendants.
- Nearest enclosing container wins; a feed directly under `<body>` gets `categoryName: null`.
- A container that also carries an `xmlUrl` counts as a feed *and* as its children's category.
- Title falls back `title → text → null`; a null title is displayed as the URL and left for the ingestion pipeline to resolve on commit.
- Entity-decoded names (`Backend &amp; DevOps` → `Backend & DevOps`) come free from the DOM parser.
- `normalizeCanonicalUrl` returning `null` (relative, `javascript:`, credential-bearing, empty) drops the outline and increments `invalidUrlCount`.
- Errors reuse `FeedParserError` codes: `empty_input` for blank/whitespace, `malformed_xml` from the `DOMParser` error handler, `missing_feed_structure` when there is no `<opml>` root or no `<body>`.
- Export `OPML_MAX_BYTES = 1_048_576` and `OPML_MAX_ENTRIES = 500` from this module so client, server, and tests share one limit.

**Fixtures** in `packages/feed-ingestion/src/fixtures/` (kebab-case, matching the existing `rss-2.xml` / `malformed-broken.xml` convention): `opml-minimal.xml`, `opml-deep-nesting.xml`, `opml-duplicate-heavy.xml`, `opml-malformed.xml`, `opml-empty.xml`. The oversized case is generated in the test, not committed.

One test reads the real `data/sample-feeds.opml` from the repo root and asserts the parser-level half of the acceptance criterion: **25 feed entries, 20 distinct canonical URLs** (19 real feeds + the intentionally dead one; the five edge-case outlines all repeat a URL already present), **5 named categories plus `Subcategory`**, and the nested Smashing entry landing in `Subcategory` rather than `Nested Category`.

## Step 2 — Import service + tRPC procedures

**Create:** `packages/api/src/opml-import.ts`, `opml-import.test.ts`, `packages/api/src/routers/opml.ts`, `routers/opml.test.ts`
**Modify:** `packages/api/src/routers/index.ts` (mount `opml`), `packages/api/src/subscriptions.ts`, `packages/db/src/feed-repository.ts`

### `opml.preview` — `registeredProcedure`, no network

Input `{ content: z.string().min(1).max(OPML_MAX_BYTES) }`. Runs `parseOpml`, then classifies every entry against two sets:

- **already-subscribed** — a new repository method (see below) resolving which canonical URLs this owner already has.
- **in-file duplicate** — second and later occurrences of a canonical URL in document order; the first occurrence stays importable.

Returns entries grouped by category name (Uncategorized last), each entry carrying `status: "new" | "duplicate-in-file" | "already-subscribed"`, plus `{ totalEntries, uniqueEntries, alreadySubscribed, duplicatesInFile, invalidUrlCount }`. `FeedParserError` maps to `TRPCError BAD_REQUEST` with the parser code as `cause`, following the `subscribe` procedure's existing error translation.

**New repository method** in `packages/db/src/feed-repository.ts`, beside the existing owner-scoped reads:

```ts
async findSubscribedCanonicalUrls(input: {
  ownerId: string; canonicalUrls: string[];
}): Promise<string[]>   // subscription ⋈ feed, filtered by owner + inArray(feed.canonicalUrl, …)
```

### `opml.importChunk` — `registeredProcedure`, does the network work

Input `{ entries: z.array(entrySchema).min(1).max(8) }` where `entrySchema = { feedUrl: string, title: string|null, categoryName: string|null }`. Per call, in order:

1. **Resolve categories.** For each distinct non-null `categoryName`, resolve-or-create for this owner in one transaction, reusing `normalizeCategoryName` and `reindexCategories` from the existing preferences path so `category_owner_position_unique` stays satisfied and `user_preference.revision` is bumped. Idempotent via the `(owner_id, normalized_name)` unique index, so repeated chunks converge. Names are trimmed and capped at 80 chars to match `createCategorySchema`; an over-long OPML category name is truncated rather than failing the entry.
2. **Validate and subscribe** each entry through the shared pipeline: `createSubscriptionService({ gateway: ctx.feedFetchGateway, repository: feedRepository }).subscribe({ ownerId, url, categoryId })`.

**Small extension required:** `subscribe` in `packages/api/src/subscriptions.ts` gains an optional `categoryId` that it forwards to `feedRepository.upsertFeed` (which already accepts `categoryId`, `customTitle`, `refreshInterval` but is never given them). The existing `ingestion.subscribe` procedure passes nothing and is unchanged. This avoids a second `assignCategory` round trip per feed.

**Concurrency — the sharp edge.** `FeedFetchGateway` does not queue: `createFetchLimiter` returns `null` when a slot is unavailable and the gateway answers `{ ok: false, code: "rate_limited" }`. Defaults are `FEED_FETCH_GLOBAL_CONCURRENCY = 4` and `FEED_FETCH_ORIGIN_CONCURRENCY = 1`, and the background refresh job may already hold slots. So the chunk runner must:

- use a worker pool of **3**, modelled on the private `mapWithConcurrency` in `apps/server/src/refresh-job.ts:300` (copy it into `opml-import.ts` as an exported helper rather than reaching into the server app);
- **serialize entries that share an origin** within a chunk, so `originConcurrency: 1` is never the cause of a failure;
- **retry once** after a short delay on `rate_limited`, and if it still fails report it as `rate-limited`, distinct from a dead feed.

Result per entry, which is the whole report vocabulary:

```ts
type OpmlImportOutcome =
  | { feedUrl: string; status: "added"; title: string; categoryName: string | null }
  | { feedUrl: string; status: "duplicate" }                        // upsert returned subscriptionCreated: false
  | { feedUrl: string; status: "failed"; code: string; message: string }   // dead, not-a-feed, unreachable
  | { feedUrl: string; status: "rate-limited" };
```

`status: "duplicate"` is not dead code — a redirect can canonicalize two visibly different URLs onto one feed, which preview cannot see. `SubscriptionError.code` and its already-user-facing message carry straight into `failed`, so the report says "This feed returned a 404", never a stack trace.

## Step 3 — `/feeds/import` route

**Restructure:** move `apps/web/src/routes/_auth/feeds.tsx` → `_auth/feeds/index.tsx` unchanged, then add `_auth/feeds/import.tsx`. This mirrors `_auth/dashboard.tsx` + `_auth/dashboard/index.tsx`; if the route generator wants an explicit layout, add a two-line `_auth/feeds.tsx` rendering `<Outlet />`. `routeTree.gen.ts` regenerates on `pnpm dev`/build and is Biome-ignored.

**Also modify:** `_auth/feeds/index.tsx` to add an "Import from OPML" `<Link>` beside the add-feed form in `RegisteredFeedsView` (the guest view is untouched — guests never see it, and `beforeLoad` on `/feeds/import` redirects a guest to `/feeds`).

**Create:** `apps/web/src/lib/opml-import.ts` + `opml-import.test.ts` — the pure half, unit-tested in `node` like `lib/subscriptions.ts` and `lib/preferences.ts`: selection state (toggle row, toggle category, initial pre-check where `status === "new"`), chunking into batches of 4, and report aggregation from outcomes into `{ added, skipped, failed }` with the per-entry detail lists.

The route is three steps in one component, driven by local state:

1. **Choose a file.** A real, visually hidden `<input type="file" accept=".opml,.xml,text/xml,application/xml">` with a `<label>`-styled button — Playwright's `setInputFiles` needs a genuine input in the DOM, and it keeps keyboard selection free. Add drag-and-drop over the same target as an enhancement, borrowing the dashed idle look from `packages/ui/src/components/attachment.tsx`. Reject `file.size > OPML_MAX_BYTES` client-side with a `role="alert"` message before reading, then `await file.text()` and call `opml.preview`.
2. **Preview.** Categories rendered as `<section>`s with an `<ul>` of rows, each row a `Checkbox` (`packages/ui/src/components/checkbox.tsx` — already in the package, unused so far) plus title, URL, and a status chip for duplicates. Category headers get a select-all checkbox. A summary line states the counts. Empty result uses the local `EmptyState` shape from `routes/_auth/search.tsx:458`, with a link back to `/feeds`. The primary button reads "Import N feeds" and is disabled at zero selection.
3. **Importing → report.** A `<progress>` element plus an `aria-live="polite"` `role="status"` announcer updated per completed chunk ("Imported 8 of 19 feeds"), following the sr-only announcer shape at `search.tsx:282`. On completion the report lists added / skipped / failed with per-feed reasons, and offers "Back to feeds". Failures are listed individually, each naming its cause.

On finish, invalidate `trpc.ingestion.subscriptions`, `trpc.ingestion.navigation` (the sidebar depends on it), and `trpc.preferences` (categories and `revision` moved). Follow the `subscriptionMutation` wiring at `feeds.tsx:136-160`.

**Accessibility**, matching what the app already does: focus moves to each step's `<h2 tabIndex={-1}>` on transition; every control labeled; `aria-busy` on the importing region; lucide icons `aria-hidden`; `min-h-11` targets; no color-only status — each chip pairs an icon with text. Styling uses Tailwind utilities over the tokens in `packages/ui/src/styles/globals.css`, `rounded-none` house style.

## Step 4 — Documentation

- **README** — a new "OPML import" section in the style of the existing "Reading layouts" and "Search" sections: the flattening rule with the sample file's nested case worked through, why validation happens on commit rather than in preview, why the commit is chunked, and how duplicates are classified. This is the "documented rule" the acceptance criteria require.
- **`docs/superpowers/specs/2026-09-06-per-53-opml-import-design.md`** and a copy of this plan at **`docs/superpowers/plans/2026-09-06-per-53-opml-import.md`**, matching the existing per-issue convention.

## Verification

Test-driven throughout — each step starts with a failing test. Existing conventions: co-located `*.test.ts`, `describe`/`it` from `vitest`, fixtures loaded via `new URL("./fixtures/…", import.meta.url)`, network faked by injecting an `HttpTransport` (see `fetch-gateway.test-helpers.ts`), never by mocking `fetch` in the ingestion package.

**Unit** — `pnpm test:unit`
- `parse-opml.test.ts`: missing `type`; lowercase `xmlurl`/`htmlurl`; `xmlUrl`-only outline; three-level nesting → nearest ancestor; body-level feed → Uncategorized; entity-decoded `Backend & DevOps`; malformed XML → `malformed_xml`; empty → `empty_input`; non-OPML root → `missing_feed_structure`; over-`OPML_MAX_ENTRIES` file; relative/`javascript:` URL counted as invalid; and the `data/sample-feeds.opml` shape assertion.
- `opml-import.test.ts`: origin serialization, pool cap of 3, retry-once on `rate_limited`, outcome mapping from `SubscriptionError`.
- `apps/web/src/lib/opml-import.test.ts`: selection, chunking, aggregation.

**Integration** — `pnpm test:integration` (needs `pnpm db:start && pnpm db:migrate && pnpm db:concurrent-indexes`)
- `packages/db/src/feed-repository.integration.test.ts`: `findSubscribedCanonicalUrls` owner-scoping.
- New `packages/api/src/routers/opml.integration.test.ts`: full import against a real Postgres with an injected transport serving fixture XML — asserts categories created at correct positions, `revision` bumped, a re-run of the same file reporting every entry as `duplicate` and creating nothing, and a 404-serving entry reported as `failed` while its siblings still import.

**E2E** — `pnpm test:e2e` — new `e2e/opml-import.spec.ts`, driving by role/label like `categories.spec.ts`: keyboard-only file selection via `setInputFiles`, preview grouped by category with duplicates pre-unchecked, select-all per category, the disabled-at-zero button, and the guest redirect. The commit path stays in integration tests, since e2e has no local feed server.

**Manual, against the real file** — `pnpm dev`, sign in, `/feeds/import`, choose `data/sample-feeds.opml`:
- preview reports 25 entries, 20 importable, 5 in-file duplicates, grouped into Frontend / Design / Backend & DevOps / General Tech / AI & ML / Subcategory / Uncategorized;
- import reports **19 added, 5 skipped as duplicates, 1 failed** (`https://example.com/this-feed-does-not-exist.xml`) with no crash;
- re-running the same file reports 0 added, 24 duplicates, 1 failed.

**Gates** — `pnpm lint`, `pnpm check-types`, then `pnpm ci` before opening the PR.

## Out of scope

OPML **export** (PER-54), scheduled re-import, per-feed refresh-interval import, and OPML `<head>` metadata beyond ignoring it.
