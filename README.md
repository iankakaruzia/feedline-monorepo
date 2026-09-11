# Feedline

Feedline is a customizable RSS and Atom reader for developers, designers, and tech professionals. The application uses a React/Vite client, a Hono/Node API, PostgreSQL, and Better Auth in a pnpm monorepo.

Linear is the source of truth for product requirements and architecture:

- [Project Reference Index](https://linear.app/ikro-personal/document/project-reference-index-4fff4f9a0728)
- [Application architecture and runtime](https://linear.app/ikro-personal/issue/PER-18/decide-application-architecture-and-runtime)
- [Persistence, authentication, and guest sessions](https://linear.app/ikro-personal/issue/PER-19/decide-database-authentication-and-guest-session-architecture)
- [Refresh, caching, observability, and hosting](https://linear.app/ikro-personal/issue/PER-16/decide-refresh-jobs-caching-observability-and-hosting-architecture)

The initial portfolio hosting profile uses Vercel Hobby and Render Free. Render Free's cold start is a documented limitation, not evidence that the production performance target is met.

## Features

- **TypeScript** - For type safety and improved developer experience
- **TanStack Router** - File-based routing with full type safety
- **TailwindCSS** - Utility-first CSS for rapid UI development
- **Shared UI package** - shadcn/ui primitives live in `packages/ui`
- **Hono** - Lightweight, performant server framework
- **tRPC** - End-to-end type-safe APIs
- **Node.js** - Runtime environment
- **Drizzle** - TypeScript-first ORM
- **PostgreSQL** - Database engine
- **Authentication** - Better-Auth
- **Biome** - Linting and formatting
- **PWA** - Progressive Web App support

## Getting Started

From a clean clone:

```bash
pnpm install
pnpm db:start
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env
pnpm db:migrate
pnpm db:concurrent-indexes
pnpm dev
```

Open [http://localhost:3001](http://localhost:3001) for the web app and [http://localhost:3000](http://localhost:3000) for the API.

Replace placeholder secrets before any shared or production use. For CI-like local isolation you may instead copy `tests/fixtures/ci-server.env` and `tests/fixtures/ci-web.env`; those fixture values are not for shared or production use.

## Database Setup

PostgreSQL is provided by Docker Compose (`pnpm db:start`). Apply the schema with:

```bash
pnpm db:migrate
pnpm db:concurrent-indexes
```

Use `pnpm db:migrate`, not `pnpm db:push`, even locally: the schema now depends on the `unaccent` extension and the `feedline_search` text search configuration, which only the migration files create. The second command builds the indexes that cannot ship inside a transaction — see [`docs/database/per-24-migrations-and-retention.md`](docs/database/per-24-migrations-and-retention.md).

## Quality checks

CI-equivalent commands (requires Postgres for integration and e2e):

```bash
pnpm lint
pnpm check-types
pnpm test:unit
pnpm build
pnpm dist:guard
pnpm test:integration
pnpm exec playwright install --with-deps chromium
pnpm test:e2e
```

Or run the aggregate script (same gates; Playwright needs OS browser deps locally):

```bash
pnpm ci
```

GitHub Actions installs Chromium with system dependencies and runs the same gates on pull requests and `main`. Enable branch protection on the `CI` workflow jobs so failures block integration.

| Script | Purpose |
| --- | --- |
| `pnpm lint` | Non-mutating Biome check (CI-safe) |
| `pnpm check` / `pnpm lint:fix` | Biome with autofix |
| `pnpm test:unit` | Vitest unit smoke |
| `pnpm test:integration` | API smoke against disposable Postgres |
| `pnpm test:e2e` | Playwright landing-page smoke |
| `pnpm dist:guard` | Fail if `apps/web/dist` contains challenge reference material |

## Design tokens

Linear Brand Kit and Design Tokens CSS are the source of truth for Feedline visual values. Local `starter/tokens.css` is a derived sync copy ([`REFERENCE.md`](REFERENCE.md)).

When Brand Kit values change:

1. Update the Linear Brand Kit / Design Tokens CSS documents
2. Refresh `starter/tokens.css`
3. Remirror the values into the shadcn mapping in `packages/ui/src/styles/globals.css`

The running app consumes Brand Kit through that shadcn mapping (not by importing `starter/tailwind.css`). Theme defaults to the operating system preference (`system`); users can override light/dark/system in the UI.

## Environments

| Profile | Handling |
| --- | --- |
| Development | Local apps + Docker PostgreSQL; copy `apps/*/.env.example` into `.env` |
| Test | CI and Playwright inject `tests/fixtures/*`; disposable database; `NODE_ENV=test` |
| Preview | Isolated Neon branch + preview secrets; sync web with `pnpm env:preview`; set API secrets on Render |
| Production | Dedicated Neon + production credentials; sync web with `pnpm env:production`; set API secrets on Render |

Required variables and optional feed-fetch limits (all validated by `@feedline-monorepo/env`):

| App | Variable | Notes |
| --- | --- | --- |
| Server | `DATABASE_URL` | PostgreSQL connection string |
| Server | `BETTER_AUTH_SECRET` | Min 32 characters |
| Server | `BETTER_AUTH_URL` | Auth base URL (may fall back from Vercel origin) |
| Server | `CORS_ORIGIN` | Browser origin allowed by the API |
| Server | `NODE_ENV` | `development` \| `production` \| `test` |
| Server | `RESEND_API_KEY` | Resend API credential; server-only |
| Server | `RESEND_FROM_EMAIL` | Verified sender, e.g. `Feedline <auth@ikro.app>` |
| Server | `FEED_FETCH_TIMEOUT_MS` | Optional; feed request timeout; defaults to `10000` |
| Server | `FEED_FETCH_MAX_RESPONSE_BYTES` | Optional; maximum feed response size; defaults to `2097152` |
| Server | `FEED_FETCH_MAX_REDIRECTS` | Optional; maximum validated redirects; defaults to `5` |
| Server | `FEED_FETCH_GLOBAL_CONCURRENCY` | Optional; maximum global feed requests; defaults to `4` |
| Server | `FEED_FETCH_ORIGIN_CONCURRENCY` | Optional; maximum requests per origin; defaults to `1` |
| Web | `VITE_SERVER_URL` | Public API URL for the browser client |

`SKIP_ENV_VALIDATION` is for Docker image builds only. Do not set it for local `pnpm dev` or runtime deploys — missing configuration must fail clearly via Zod.

Vercel sync (`pnpm env:preview` / `pnpm env:production`) uploads web public env from `apps/web/.env`. Server secrets for Render are configured in the Render dashboard and are not uploaded by that script.

## Secret handling and rotation

- Server secrets are read only through `@feedline-monorepo/env/server`. Never put secrets in `VITE_*` variables.
- `.env` files are gitignored. Commit only `.env.example` placeholders and non-production CI fixtures.
- Do not log secrets, session tokens, or authorization headers.
- Rotate `BETTER_AUTH_SECRET` and database credentials on suspected leak or ownership change.
- After rotating `BETTER_AUTH_SECRET`, expect existing sessions to become invalid.
- Update Render, Vercel, and local `.env` copies in the same change window.
- Future provider keys (QStash, Resend, Sentry) follow the same rules when those features land.

## Guest sessions

The landing page's `Try as Guest` action calls the server-owned `POST /api/guest` endpoint. The server resumes the current anonymous session when one exists, otherwise it creates one through Better Auth. Guest cookies are browser-session cookies: they omit `Expires` and `Max-Age`, while the database session remains subject to the 24-hour server-maintained inactivity limit.

Guest data is temporary and owned by the verified anonymous Better Auth user. It is never selected by a browser-supplied guest ID. Signing out, expiry, or clearing the session starts a fresh guest identity. Signing up uses Better Auth's anonymous account-linking flow; curated guest feed seeding is documented and implemented separately in PER-46.

## Reading destinations

The item list answers to one destination at a time, carried in the URL: nothing means All Items, `?category=<id>` a category, `?feed=<id>` a feed, and `?uncategorized=true` the feeds you have not filed. Exactly one may be set. The destination is part of the query key and is sealed into the opaque page cursor, so changing it starts a fresh first page and a cursor can never be replayed against a scope it did not come from.

### Uncategorized is a destination, not an absence

It used to be a sidebar disclosure: a heading with counts and nowhere to go, because the query had no way to say "no category". Everything a category has, it now has — its own list and counts, its own empty state, its own mark-all-as-read and refresh scope, an entry in Cmd/K, and a filter in search.

It means **not filed into a category you still have**, which is wider than `category_id is null`. Deleting a category keeps its row for a ten-minute undo window while removing it from the sidebar, and the sidebar has always counted its feeds under Uncategorized during that window. Reading the rule the same way in the query is what keeps the list and the number above it in agreement.

Its empty state says "Nothing is waiting to be filed" rather than apologising. Nothing is missing there — either everything is filed or nothing is followed yet, and both are fine.

## Reading layouts

Feedline ships three layouts, chosen with the segmented control in the All Items header and stored as one global preference (`user_preference.layout`). The control writes through the same revision-guarded `preferences.update` mutation as the settings page on `/feeds`, so the two stay reconciled.

| Layout | Shows | Hides | For |
| --- | --- | --- | --- |
| **Standard** (default) | Source, title, excerpt, time, actions | — | Reading down a quiet list |
| **Compact** | Source, title, time, read state, actions | Excerpt | Scanning a backlog |
| **Split** | Compact list beside the article reader | Excerpt | Triaging on a large screen |

### Why three and not six

The design challenge lists card grids, magazine, and multi-column as options. Feedline ships none of them because its list items carry no image field — only a 20px source favicon. Card and magazine layouts would be mostly empty frames for the many feeds that publish no imagery, so every Feedline layout is typographic instead, and a feed without images is never a degraded feed. That leaves density and focus, which is what three layouts cover.

### Why the preference is global

Per-category layouts would change the shape of the list as a reader moves through the sidebar, trading a small expressive gain for a constant orientation cost. One global choice keeps the reading surface predictable. It persists indefinitely for a signed-in reader and for the life of the browser-session cookie for a guest, since guests are real anonymous Better Auth users backed by the same table.

### Why split needs 72rem

Split is offered only at 1152px and wider: `--sidebar-width` (16.25rem) plus a 22rem list pane plus a reader pane of at least 30rem plus gutters. Below that the reader column is too tight for long-form text, so split falls back to the focused single column and articles open on their own full-width route. A resize never rewrites the stored preference, so widening the window brings split back, and the switcher says so rather than silently changing the selection.

Selection and filter survive a layout change for free: the open article is a route param and the category or feed filter is a search param, so only the arrangement around them changes. List scroll position is restored proportionally, since row heights differ between densities.

Read and unread are marked by a dot in a fixed-width gutter plus title weight — never by color alone — and the selected row in split adds a left accent bar and `aria-current`.

## Search

`/search` searches the titles and descriptions of every item Feedline has stored for you, narrowed by feed, category, or date range. The query and every filter live in URL search params, so a search is shareable and browser history behaves. `/` reaches search from anywhere; inside a text field it stays an ordinary character.

### Why the text search configuration changed

PER-24 left a generated `tsvector` built with PostgreSQL's `simple` configuration. It folds case but nothing else, so `cafe` could not find `café` and `indexing` could not find `index`. Migration 0012 installs `public.feedline_search` — the `english` configuration with `unaccent` ahead of `english_stem` — and 0013 rebuilds the column as `feed_item.search_vector`:

```sql
setweight(to_tsvector('public.feedline_search', coalesce(title, '')), 'A') ||
setweight(to_tsvector('public.feedline_search', coalesce(summary, '')), 'B')
```

Title carries weight `A` and summary weight `B`, so under `ts_rank_cd`'s default weights a headline match outranks a passing mention in a description. `setweight`, `tsvector` concatenation, and `to_tsvector(regconfig, text)` are all `IMMUTABLE`, which is what lets this stay a stored generated column rather than trigger-maintained state.

Its GIN index ships through the non-transactional rollout described in [`docs/database/per-24-migrations-and-retention.md`](docs/database/per-24-migrations-and-retention.md): run `pnpm db:concurrent-indexes` after `pnpm db:migrate`.

### Matching a word that is still being typed

Results arrive as you type, so the last token is matched by prefix — otherwise `postg` would find nothing until the word was complete. The committed part of the query goes through `websearch_to_tsquery`, which handles quoted phrases, `or`, and `-negation` and never raises on malformed input. The trailing token becomes a prefix term, but only when doing so cannot change the meaning: a negated token, an operator word, a token inside an unterminated quote, or one containing anything that is not a valid lexeme character is left committed instead.

Stemming and prefix matching pull in opposite directions at the margins. `index` and `indexing` both find `indexing`, because the stored lexeme is `index`; `indexi` finds nothing, because no stored lexeme starts that way. This is inherent to stemming an index, and the alternative — dropping the stemmer — costs far more matches than it saves.

### Why search pages by offset

The rest of the app pages by keyset cursor. Search does not, because relevance rank depends on the query and cannot be indexed: the matching rows have to be ranked in memory whatever the cursor looks like. Instead the match set is bounded to a 500-result window and paged by offset, wrapped in the same opaque base64url envelope, so `nextCursor` on the wire is indistinguishable from the item list's. The cursor carries a fingerprint of the query, filters, and sort, so an offset can never be replayed against a different result set.

### Highlighting without rendering feed HTML

`ts_headline` marks matched terms with two control characters, and the client splits on them to build `<mark>` elements. No markup crosses the wire and the browser never sees `innerHTML`, so a feed cannot inject anything through a search result. The delimiters are stripped from the source text before highlighting, so a feed cannot forge a highlight either; a unit test in `packages/db` compares the two copies of the pair, since the web app cannot import the database package without pulling the driver into its bundle.

Short descriptions are returned whole. Only text past 400 characters is reduced to a single window around the match, which opens with an ellipsis to show it was cut — otherwise a term buried deep in a long description would never be visible in a two-line excerpt.

### Scope

Every search joins `subscription` before `feed_item` and filters on `owner_id`, so a reader only ever matches items from feeds they subscribe to. Guests are anonymous Better Auth users, so they reach search through the same procedure and the same predicate as a signed-in reader, with no separate path.

## Saved items

`/saved` is the read-later list: save from the feed list, from search results, or from the reader, then sort by date saved or date published and search within what you kept. The sidebar carries the count. `s` saves or unsaves the article you are reading; inside a text field it stays an ordinary letter.

Saving needs no migration — PER-24 shipped the `bookmark` table and the `(owner_id, created_at DESC, item_id DESC)` index this list pages on, and the guest account transfer already carried bookmark rows across sign-up. Guests therefore save exactly like anyone else: the rows are theirs, they come along if the guest creates an account, and they are purged with the guest if not.

### Saved articles outlive unsubscribing

Removing a feed already promises that "articles, read state, and bookmarks stay available", and the retention rules never prune a bookmarked item. So the saved list is scoped by the bookmark rather than by a live subscription, joining `subscription` only to prefer a custom source title where one still exists. `feedRepository.getItem` was widened the same way, or a saved article from a dropped feed would have been a 404 from its own list.

The one asymmetry: **saving** an item requires a live subscription — the same ownership probe read state runs, so you can only save what your own feeds delivered — while **reading and removing** need only the bookmark row. An item saved before you unsubscribed stays yours to read and to discard.

### Paging and searching

Both sorts page by strict keyset, not by offset. Search pages by offset because relevance rank cannot be indexed; ordering here is always by date, so that reason does not apply. The cursor carries a fingerprint of the sort and the search term, so a page boundary taken under one can never be replayed against the other.

Searching within saved items reuses the `feedline_search` index described above, so `cafe` finds `café` and `index` finds `indexing`, with the same `<mark>` highlighting and the same guarantee that no feed markup crosses the wire. It filters without reordering: relevance ranking is not offered, because a read-later list is walked through in order rather than ranked.

### Removing is reversible in the one place it needs to be

Everywhere an item stays on screen, the toggle is its own undo and a live region says what happened. On `/saved` the row disappears, so removal returns the instant it was saved under and Undo passes that back — the row returns to where you last saw it, not to the top of the list. Saving is idempotent on both sides, so a double click can neither create a second row nor leave the page disagreeing with the server.

## OPML import

`/feeds/import` takes an OPML file from another reader, shows what is in it, and saves only what you choose. Importing needs an account: guests read the curated collection and own no feed configuration, so the procedures are `registeredProcedure` and the route shows a notice instead of a picker.

### How a file becomes categories

OPML lets an outline nest arbitrarily deep, but a Feedline feed belongs to exactly one category. **The nearest enclosing outline wins.** A feed inside `Nested Category > Subcategory` is filed under `Subcategory`, not `Nested Category` and not `Nested Category / Subcategory`; a feed sitting directly in `<body>` is Uncategorized. Nearest-ancestor keeps the name the file's author actually attached to that feed, and keeps sidebar names short — a joined path would put `Nested Category / Subcategory` in a column sized for one word.

An outline counts as a feed when it has an `xmlUrl`, whatever its case, and `type` is never consulted — real exports omit it. An outline that carries both a URL and children is a feed *and* its children's category. Titles fall back `title → text → the URL itself`. Category names match existing categories case-insensitively, so a second import of `BACKEND & DEVOPS` reuses the `Backend & DevOps` you already have rather than creating a twin.

### Why feeds are validated on commit, not in preview

Validating a feed is a live fetch with a 10-second timeout. Doing that for a 20-feed file before showing anything would mean staring at a spinner for half a minute, and throwing the work away if you cancelled. So the preview is pure parsing — instant, and honest that it has not talked to any server yet — and the fetch happens once, when you confirm. The cost is that a dead feed is not visible until the report; the benefit is that the review step, which is the part that needs your attention, appears immediately.

Duplicates do not need the network to be found. A URL repeated inside the file is flagged from the parse, and a URL you already subscribe to is matched against `feed.canonical_url` in one query. Both start unchecked, and a category header selects or clears its whole group if you disagree.

### Why the commit is chunked

The browser sends four feeds per request and accumulates the results, rather than one request that runs until every feed is checked. That keeps each request short — the hosting profile is Render Free — and it is what makes the progress bar real rather than an animation. The server stays stateless between chunks: the entry list lives in the browser, and every chunk re-resolves its categories idempotently.

The fetch gateway refuses rather than queues when its slots are full (`FEED_FETCH_GLOBAL_CONCURRENCY`, `FEED_FETCH_ORIGIN_CONCURRENCY`), so the importer runs a pool of three and never puts two feeds from the same origin in flight at once. A refusal is retried once and, if it persists, reported as busy rather than dead — "we could not check this" and "this feed is gone" are different answers and the report keeps them apart.

### What the report distinguishes

`added` is a subscription that did not exist. `duplicate` is one that did — which can still happen at commit for a URL the preview thought was new, because a permanent redirect can canonicalize two spellings onto one feed. `failed` carries the reason the ingestion pipeline gave, so the report says "The feed URL could not be found." rather than a stack trace.

Re-importing the same file is therefore safe: `feed.canonical_url` is globally unique and `subscription` is unique per `(owner_id, feed_id)`, so a second run adds nothing, keeps the categories and custom titles you set, and reports every entry as a duplicate. This is the persistence contract in [`docs/database/per-29-deduplication-and-upserts.md`](docs/database/per-29-deduplication-and-upserts.md), not new behavior.

The supplied `data/sample-feeds.opml` holds 25 feed outlines across 20 distinct URLs. It imports as 19 added, 5 duplicates, and 1 dead feed, which `packages/api/src/routers/opml.integration.test.ts` asserts against the real file.

## OPML export

`/feeds` offers the reverse trip: one button downloads every feed you follow as an OPML 2.0 file, filed under the categories you put them in and named `feedline-subscriptions-<date>.opml`. The file is the whole list — a reader who wants less can edit it — and it is exactly what `/feeds/import` reads back, which `packages/api/src/routers/opml.integration.test.ts` proves by importing a file, exporting it, and importing the export back as nothing but duplicates.

### What is in the file, and what is deliberately not

Each feed carries its title, its address, its site address, and its description. That is all a subscription list is.

**No health, read state, bookmarks, or account data leaves in the file.** That is not a rule someone has to remember: `feedRepository.listSubscriptionsForExport` is a separate, narrower query from the one the feed list uses, and it never selects those columns. Adding one there is a decision to publish it.

A feed travels under the name you gave it rather than the one its publisher chose — the file is a copy of your list, not of theirs. Categories come out in your own order with uncategorized feeds last, the same order the sidebar shows, and a category you have deleted but not yet finalized reads as no category, because you have already stopped seeing it. A category holding no feeds is left out: an outline with nothing beneath it is a label no importer can act on, so writing it would produce a name that vanishes on the next read.

### Why guests can export

Importing needs an account; exporting does not. It writes nothing and a guest owns real subscriptions — the curated nineteen — so the procedure is `protectedProcedure` and the control sits in the guest feed view too. Someone evaluating Feedline who will never sign up can still press Export and get a real file, and a feature only reachable behind a sign-up would be invisible to exactly the audience guest mode exists for.

### Why an empty account gets no file

Following nothing yields no download. `/feeds` already answers that case with starter packs and an import link, which is more use than a well-formed file with an empty body. One component makes that call from the subscription count, so the registered and guest views cannot disagree about it.

### Escaping, and the one thing that cannot be escaped

Attribute values escape `&`, `<`, `>`, `"` and `'`. Text outside ASCII is written as UTF-8 under the declared encoding rather than entity-encoded, so `Café ☕` stays readable in the file itself.

Tab, line feed and carriage return get written as `&#9;`, `&#10;` and `&#13;` rather than left as themselves. XML turns literal whitespace inside an attribute into a plain space before a parser hands the value back, so a description with a line break in it would otherwise come out one line shorter than it went in. A character reference is exempt from that rule and survives.

Control characters XML cannot represent are dropped rather than escaped, because there is no legal escape to write them as — `&#7;` is exactly as illegal as a raw bell. The parser already encoded that rule; the serializer shares it rather than keeping a second copy.

`dateCreated` is RFC 822 (`Mon, 07 Sep 2026 12:30:00 GMT`), which is what OPML 2.0 asks for. `data/sample-feeds.opml` happens to use ISO 8601, but that file is a hand-authored fixture, not a statement about what Feedline emits.

### The one asymmetry

`OPML_MAX_ENTRIES` caps an *import* at 500 feeds, because each entry there costs a live fetch. Export has no such cost and no such cap, so an account past 500 feeds produces a file Feedline itself would refuse to re-import. Truncating someone's subscription list to preserve a symmetry nobody asked for would be the worse answer.


## Onboarding and empty states

A new account lands on `/welcome` before it lands on the dashboard. Two lanes share the screen: pick subjects to read about, or paste an address you already follow and go. Skipping is one click and leaves you on a dashboard that explains itself.

Guests never see it. They already read the curated collection, and a guest who signs up brings those subscriptions with them, so the feed count keeps them out with no rule of its own.

### Why a route and not a modal

`/welcome` is a real route inside the authenticated layout. Skipping, going back, going forward and sharing a link are then ordinary navigation rather than bespoke state, and the auth guard, application shell, skip link and account menu all come for free.

A modal was the obvious alternative and the wrong one: the UI/UX guidance rules modals out for routine actions, and one would have needed a Dialog primitive the design system does not ship. Expanding the dashboard's empty state in place was the closer call — it needs no new route — but it leaves nothing to navigate between and puts a five-pack picker in a column sized for a reading list.

You are sent there from `/dashboard` when you are registered, follow nothing, and have not already finished or skipped. That guard reads two queries the shell loads anyway, so it costs no extra request, and it sits on the dashboard rather than the shared authenticated layout, whose check runs on every navigation and stays a session check.

**Onboarding is offered at most once per browser session.** The server records a skip so it sticks across visits, but that cannot be the only guard: the redirect reads a cached snapshot, and if recording ever failed there would be nothing to stop the dashboard sending you straight back into onboarding you just left. `e2e/onboarding.spec.ts` covers both exits.

### Why the starter packs are the guest collection

The five packs are the five categories in `data/sample-feeds.json` — the same nineteen feeds a guest browses. Reusing the manifest means onboarding offers exactly what the guest experience already stands behind, needs no second source of feed definitions, and needs no new Linear document, which `REFERENCE.md` would otherwise require. `apps/server/src/guest-seed.ts` and `apps/web/src/lib/starter-packs.ts` both read it and assert the same five-and-nineteen shape, so a change to the manifest fails in both places rather than quietly giving them different collections.

The manifest's `edgeCases` entries are ignored here. They exist to exercise OPML import and include a deliberately dead URL.

Pack names become category names, so choosing Frontend and Design gives you those two categories in the sidebar rather than one undifferentiated list. Every site inside a pack has its own checkbox: the packs are a suggestion, not a decision.

### Why starter feeds are checked rather than seeded

Guest mode seeds in a single transaction with no network and lets the refresh job fill in later. Onboarding deliberately does not. Every selected feed goes through the same validated path a hand-typed URL takes, so titles are real, a curated feed that has gone dead is **reported rather than silently stored**, and the report can tell added from already-subscribed from failed.

That costs seconds instead of milliseconds, spent against a real progress bar rather than an animation — the browser sends four feeds per request, exactly as OPML import does. The two share one implementation in `packages/api/src/bulk-subscribe.ts`; the work is identical once a source has been reduced to feed URLs and category names, and one implementation is what keeps their duplicate handling and error vocabulary from drifting apart.

### What "intentionally empty" means

Skipping is a real answer, so it is stored: `user_preference.onboarding_completed_at`, null until you finish or skip. It cannot be inferred from the feed count, because following nothing on purpose and following nothing yet look identical from there.

It is the one write to that row that ignores the `revision` conflict protocol every other preference obeys. That protocol exists because two tabs reordering categories genuinely disagree; completion cannot, since both tabs want the same outcome. Bumping the revision would invalidate one an open tab is holding for an optimistic category update, for nothing.

### Three reasons a screen is empty

Every empty screen answers two questions — why there is nothing here, and what to do about it — through one component that makes both mandatory.

The distinction that matters is **why**. An empty dashboard used to say "Add a feed to start collecting articles" whether or not you had feeds, which told a reader whose subscriptions simply had not been fetched yet to do something they had already done. Those are now separate:

- **Following nothing** — offers the starter packs and adding a feed.
- **Following things, nothing fetched** — explains that articles arrive as each site is checked.
- **A filter matched nothing** — offers the way back to everything.

`/feeds` gained an empty state where it previously rendered nothing at all, search dropped its own private copy of the same box, and its error says what failed instead of "something went wrong". `apps/web/src/lib/feed-items.test.ts` asserts the three reasons.

### Why the next steps are a list and not a tour

After onboarding, the shell carries three next steps: follow some sites, group them into categories, pick a reading layout. Each is derived from state the shell already holds, so the list ticks itself off as you work and can never claim you have not done something you have. It takes no focus, blocks nothing, is dismissible, and removes itself once complete.

It waits until you have at least one feed — before that the empty states are already saying what to do — and stays off `/welcome`, where onboarding is giving its own guidance. Two sets of next steps on one screen is one too many.

## Refresh

Feedline checks your feeds on its own every 15 minutes, 30 minutes, or hour — or never, if you set the interval to manual only. The Refresh button in the reading list header checks them right now and tells you what it found. The header carries when your feeds were last reached, and articles that arrive while you are reading wait behind a banner rather than moving the list.

### The interval used to do nothing

`user_preference.refresh_interval` has been written by the settings dropdown since PER-31, but scheduling read `subscription.refresh_interval`, which nothing ever wrote. Every feed ran on that column's `1800` default no matter what you chose. Demand now comes from the preference, the second column is dropped, and changing the interval recomputes `feed.next_fetch_at` for your feeds instead of leaving them a cycle behind.

A canonical feed is shared between readers, so its cadence is the shortest automatic interval among the people who follow it — the rule the [refresh ADR](https://linear.app/ikro-personal/document/adr-feed-refresh-caching-observability-and-hosting-caf54aea754b) always specified. A reader who has never opened settings has no preference row yet and counts as the default.

Feeds in a retry backoff are left alone by that recomputation. Choosing "every 15 minutes" is not a request to hit a failing server four times an hour, and the failure path owns `retry_at`.

### Refresh fetches; it does not queue

The old per-feed retry marked a feed due and answered "the feed will be checked in the background" — the fetch then happened on the next five-minute QStash tick. That is a truthful sentence about a useless control, and it misses the under-five-second budget for an individual feed.

`ingestion.refresh` marks the named feeds due and runs the ingestion job on them inside the request. It is the same job the schedule runs, with `feedIds` set, so conditional requests, leases, backoff and the `feed_fetch_attempt` record all behave identically. Marking due clears `retry_at` on purpose: a feed in a 24-hour permanent-failure backoff is exactly the one you press refresh on.

### Four in flight, one feed each

One request that refreshed nineteen feeds would run for most of a minute against the Render Free profile, and its progress bar could only be an animation. So the browser keeps four single-feed requests in flight and starts the next as each one returns. The progress bar counts real work, and the server keeps no state between requests.

Four matches the fetch gateway's global concurrency, which refuses rather than queues. One feed per request is what keeps a slow feed from holding others back: it occupies one slot for its ten-second deadline while the other three keep moving. `ingestion.refresh` travels on its own unbatched link, since calls sharing a batch would share one response and wait for the slowest.

### Five outcomes, because they mean different things

`updated` carries a count. `unchanged` covers a 304 *and* a fetch that parsed but added nothing — both mean nothing new to read. `in_progress` is the coalescing answer: the feeds were marked due immediately before the run, so the only thing that can hold one back is a live lease, and reporting that beats either blocking or pretending. `busy` is the fetch gateway turning us away, which is not the feed being broken and must not read like it — so it leaves the feed's health and backoff untouched, since `feed` rows are shared and one reader's busy moment must not show everyone else an error. `failed` carries the same sentence the health badge shows, so "The feed URL could not be found." reaches you instead of a code.

Clicking twice is safe in both directions: the button disables itself while a run is in flight, and a feed the schedule is already fetching comes back `in_progress` rather than being fetched twice.

### Arrivals wait; a refresh you asked for does not

`↑ 7 new articles — Show` is pinned above the list and nothing moves until you press it, so your scroll position, your place in a long list, and the row under your cursor all survive. Pressing Show moves the marker, so an article is counted as new exactly once.

A refresh you pressed is the opposite case. Those articles land in the list directly and the result is announced, because you are already looking at the answer and a banner restating it would be a second notification for one action.

### One query answers both questions

`ingestion.refreshStatus` returns the newest successful fetch in the current scope, how much has arrived since the list loaded, and the feed ids a scoped refresh would act on. "Updated 3 minutes ago", the banner, and the button's target are three readings of one cheap query, so the control and the status can never describe different feeds.

It polls at the cadence you chose, and not at all on manual only — a hidden faster cadence would make "Every hour" untrue. Returning to a backgrounded tab refetches it regardless, so coming back shows what arrived while you were away.

The marker it counts against is issued by the server, never the browser. Arrivals are compared against a server timestamp, so a browser clock running slow would show you the same articles forever with no way to clear them.

"Manual only" is honoured on the failure path too: a feed nobody wants fetched automatically records its failure but is given no retry time, because a retry time alone is enough to put it back in the scheduled sweep.

### Guests refresh; guests do not configure

A guest owns the curated nineteen and their fetches coalesce through the same lease as anyone else's, so `refresh` and `refreshStatus` are `protectedProcedure` — the same reasoning OPML export records. Someone evaluating Feedline who will never create an account still sees the feature work.

The interval stays account-only. It is a durable choice about background work on an identity that dies with the browser session, so guests run on the 30-minute default and the account invitation says what signing up adds.

## When feeds fail

A failing feed says what happened in plain words, whether it is expected to pass, when its articles last arrived, and what Feedline will do next. It never costs you the feeds that work. The full design is in [`docs/superpowers/specs/2026-09-10-per-59-feed-failure-recovery-design.md`](docs/superpowers/specs/2026-09-10-per-59-feed-failure-recovery-design.md).

### One vocabulary

`describeFeedFailure` in `packages/feed-ingestion` names every fetch failure — timed out, couldn't connect, not found (404), gone (410), server error (5xx), rate limited (429), access denied (401/403), unreadable feed, and each way an address can break Feedline's fetch policy. The server and the browser both use it, so the badge, the refresh result and the notice cannot drift apart.

Whether a failure is temporary or permanent is the server's verdict, and each failure carries a Temporary or Permanent label. What happens next comes from `feed.retry_at`, so a reader on manual only is told to refresh rather than promised a retry that is not coming.

### What survives a failure

Failures never delete articles or clear the last successful fetch. Adding or importing a feed counts as a successful fetch, because it is one: it records when the articles arrived and clears any older failure that fetch disproves. A failing feed's own list shows a notice above those articles with a Try again button. A quiet feed gets a gentler note: a feed that publishes twice a year is not a broken one.

### Health follows you

The app shell polls `ingestion.health` on your refresh cadence, and not at all on manual only. The sidebar carries one line — "19 feeds healthy", or "2 feeds need attention" linking to the summary on `/feeds` — and marks each erroring feed with an icon and hidden text. Stale feeds get no marker.

When a feed recovers or starts failing in the background, one polite sentence is announced: nothing on first load, nothing about going stale, and nothing about feeds you just refreshed yourself, since that refresh already said what happened. Two feeds are named; more are counted.

### Offline

Going offline shows what still works, makes refresh unavailable (still focusable, with the reason linked to the button), and stops a running refresh rather than failing it. Feeds it never reached are reported as not checked, never as broken. A request that gets no answer is Feedline's problem, not the publisher's, and the copy says so. Background refetch failures keep their last answer on screen and no longer raise a toast per poll.

## Digest

`/digest` answers "what did I miss?" — a finite, category-balanced selection of what arrived since you were last here, deliberately not the main feed. It sits first in the sidebar, above All Items.

### A visit is a gap, not a page load

`reader_visit` keeps two instants per reader: when you were last active, and when the visit before this one ended. A new visit begins on the first request four hours or more after your last activity, so a reload, a second tab or a walk to the kettle all extend the visit you are in. The digest opens at the **end** of your previous visit, not its start: articles that arrived at 09:15 while you were reading at 09:30 were not missed, and listing them as missed would not be true.

A first visit has nothing behind it and covers the last 24 hours. A gap longer than seven days is clamped to seven — a fortnight of catching up is not catching up, and the selection would become a sample of ancient news rather than of what you missed.

Every request from a signed-in reader records the visit, not just requests to `/digest`. A visit is time spent in Feedline; if only the digest advanced the marker, someone who used the app all week and opened the digest twice would be told they had been away for days. It costs one upsert, throttled to five minutes exactly as the guest liveness touch is, and it lives in its own table rather than `user_preference`, whose row is taken `for update` behind a `revision` every time you change a setting.

### What arrived, not what was published

Membership is `feed_item.received_at`. A blog that back-dates its posts, or a feed Feedline only started polling yesterday, is answered correctly by that rule and would either flood the digest or vanish from it under the other. It also settles articles with no publication date for free — those sort by when they arrived, using the same `coalesce(published_at, received_at)` the reading list files them by.

The window is two instants rather than a calendar day, so there is no midnight to be on the wrong side of and no timezone to get wrong.

### One loop is the whole balancing rule

Each category round-robins across its own sources, newest first, at most two per source. Then twenty-four slots are handed out one at a time, categories in order, skipping any that has run out. That produces "an equal share, redistributed" with no quota arithmetic: with 31, 2, 9, 58 and 4 new articles it settles on 6 / 2 / 6 / 6 / 4. A quiet category takes what it can and leaves the rest to the busier ones; a prolific site cannot become the whole of its section.

Shares proportional to volume were the alternative, and are exactly what "category-balanced" exists to prevent — the category that published fifty-eight times would be most of the digest, which is the main feed with extra steps.

Because nothing is ever taken beyond the per-source cap, the query only needs two rows per feed. A `row_number()` over each feed holds the result at 38 rows for the curated nineteen however many hundreds arrived overnight.

### It says how it chose

"Why these 24?" opens a paragraph stating the rule in plain words. Each section header carries both numbers — "6 of 31 new articles" — and links through to the rest of the category, so nothing is hidden, only unselected.

Those totals are exact rather than clamped at 99+. The 99+ rule is for notification badges, where a precise count is anxiety with no purpose; here the number is the reason the digest is twenty-four articles and not a hundred and forty-two.

### Finishing the digest does not mark anything read

There is no "mark the digest read", on purpose. The digest is a selection, not a scope: marking it read would mark twenty-four of your hundred and forty-two and leave you believing you were done. "See all" lands on the category, where marking all as read marks something that means something.

Opening an article behaves exactly as it does anywhere else, and reading on from a digest row stays inside the category it came from. Uncategorized is an absence rather than a category and the reading list has no destination for it, so that section offers "Browse all items" instead of a "See all" it could not honour. The page is also a snapshot: it is fetched once and never refetched underneath you, because its window ends at "now" and refreshing it would reshuffle the page while you were halfway down it.

### Guests read it; guests are not remembered

A guest gets the digest, following the reasoning refresh and OPML export already record. What they do not get is a marker: no visit is ever written for a guest identity, so their window is computed fresh every time and nothing about their reading outlives the browser session. The page says the window is the last 24 hours, why, and what an account adds.

## Keyboard

Feedline is meant to be read without a mouse. `?` opens the whole set, and the keyboard icon in the header opens the same overlay for anyone who does not yet know a shortcut.

| Keys | What they do |
| --- | --- |
| `j` / `k` | Move down and up the list |
| `o` or `Enter` | Open the item the cursor is on |
| `m` | Mark it read or unread |
| `s` | Save it, or remove it from saved |
| `g h` / `g s` / `g f` | Go to all items, saved, or feeds |
| `/` | Search |
| `Cmd`/`Ctrl` + `K` | Command palette |
| `?` | This list |

`j` and `k` work on every list built from the same row — all items, saved, search results, and the digest. While reading a full-page article they move to the previous and next article instead; in split view they stay with the list, which is on screen beside the reader, and `s` there means the article being read.

### The cursor is focus, not a copy of it

Pressing `j` moves real browser focus to the row. Nothing in the application remembers which row is selected, and that is the point: the focus ring is the visible indicator, `scrollIntoView({ block: "nearest" })` follows it, a screen reader announces the row because that is what focus does, and only one element can hold focus, so the cursor can never be in two places.

It also settles the awkward half of the requirement — that pointer and keyboard not fight. Clicking a row's link or button focuses that control, which is inside the row, so the row containing focus is still the row the reader means; `j` carries on from wherever the pointer left off. Rows are focusable but not tabbable, so Tab still steps through the title link and the row's buttons exactly as it did before.

The row's ring is inset rather than the offset ring used everywhere else, because a row is full-bleed: an offset ring would draw over its neighbours and, in split view, past the edge that scrolls.

### The shortcuts press the buttons you can see

`m`, `s` and `o` do not call mutations. They find the focused row and click the control inside it.

Four screens render these rows, and each brought its own optimistic update, its own live region, and in one case its own undo. A keyboard path that called the mutations directly would have been a fifth implementation and the first to drift. Clicking the visible control is what makes "keyboard and pointer never disagree" true by construction, and it is why `s` on a row in Saved gets the same Undo toast that clicking the bookmark gets.

### One rule, asked once

There is one keydown listener in the application, and it asks one pure function what a keystroke means. That function takes the clock and the half-typed prefix as arguments and returns the next one, so `g` waiting 1.5 seconds for its second key is as testable as the keys themselves — no timers, no state of its own.

The cases worth naming: an IME composing a character is never a shortcut; a text field has first claim on every ordinary character, and a `g` started outside one does not survive the reader moving into it; Escape abandons a half-typed sequence but never claims the key, because an open dialog wants it more; and `Cmd`/`Ctrl` + `K` is a chord rather than a letter, so the palette opens even from inside the search field.

### Screens claim keys by offering handlers

Split view puts a list and an article on screen together, where `j` should mean the next row and `s` should mean the article being read. So screens register a *surface* — any of next, previous, open, mark, save — onto a stack, and each intent goes to the topmost screen that answers to it. The reader simply stops offering `j` and `k` when the split pane appears beside it.

### The palette goes places; it does not do things

`Cmd`/`Ctrl` + `K` offers destinations, every category, every feed, and the three layouts. Nothing else. Every entry is a navigation or a preference, so nothing that would need undoing is ever one Enter away from someone typing at speed. Marking everything read, signing out and OPML stay behind controls that were put somewhere deliberately.

### Screen readers

Single-letter shortcuts and a screen reader want the same keys. In NVDA and JAWS these reach Feedline from focus mode, while browse mode keeps them for its own navigation; VoiceOver passes them through. The overlay says so rather than leaving it to be discovered, and every shortcut has a visible control on screen — nothing in Feedline is reachable only by keyboard.

## UI Customization

React web apps in this stack share shadcn/ui primitives through `packages/ui`.

- Change the runtime theme mapping in `packages/ui/src/styles/globals.css` (after updating Linear + `starter/tokens.css`)
- Update shared primitives in `packages/ui/src/components/*`
- Adjust shadcn aliases or style config in `packages/ui/components.json` and `apps/web/components.json`

### Add more shared components

Run this from the project root to add more primitives to the shared UI package:

```bash
npx shadcn@latest add accordion dialog popover sheet table -c packages/ui
```

Import shared components like this:

```tsx
import { Button } from "@feedline-monorepo/ui/components/button";
```

### Add app-specific blocks

If you want to add app-specific blocks instead of shared primitives, run the shadcn CLI from `apps/web`.

## Deployment

### Docker Compose

- Target: server
- Config: `docker-compose.yml` (app Dockerfiles live in `apps/*/Dockerfile`)
- Build images: pnpm run docker:build
- Start: pnpm run docker:up
- Logs: pnpm run docker:logs
- Stop: pnpm run docker:down

Environment variables are read from each app's `.env` file (baked into web builds for public variables) and overridden in `docker-compose.yml` for container networking.

For more details, see the guide on [Deploying with Docker Compose](https://www.better-t-stack.dev/docs/guides/docker).

### Vercel Services

- Target: web
- Config: `vercel.json`
- Link the project first: pnpm run deploy:setup
- Local Vercel dev: pnpm run dev:vercel
- Sync preview env: pnpm run env:preview
- Sync production env: pnpm run env:production
- Dry-run check (no upload): pnpm run deploy:check
- Preview deploy: pnpm run deploy
- Production deploy: pnpm run deploy:prod
  Vercel Services share project environment variables, but deploys do not upload local `.env` files automatically. Link the project with `vercel link`, then run the env sync command before your first deploy (otherwise the deployment starts with no env vars), or pass one-off envs with `vercel deploy -e KEY=value`.
  Pass Vercel CLI flags to the env sync command directly, for example: `pnpm run env:production --scope your-team`.

For more details, see the guide on [Deploying to Vercel](https://www.better-t-stack.dev/docs/guides/vercel).

## Git Hooks and Formatting

- Autofix locally: `pnpm check` or `pnpm lint:fix`
- CI-safe lint: `pnpm lint`

## Project Structure

```
feedline-monorepo/
├── apps/
│   ├── web/         # Frontend application (React + TanStack Router)
│   └── server/      # Backend API (Hono, TRPC)
├── packages/
│   ├── ui/          # Shared shadcn/ui components and styles
│   ├── api/         # API layer / business logic
│   ├── auth/        # Authentication configuration & logic
│   └── db/          # Database schema & queries
```

## Available Scripts

- `pnpm dev`: Start all applications in development mode
- `pnpm build`: Build all applications
- `pnpm lint`: Non-mutating Biome check
- `pnpm check` / `pnpm lint:fix`: Biome with autofix
- `pnpm check-types`: Typecheck packages and apps
- `pnpm test:unit` / `pnpm test:integration` / `pnpm test:e2e`: Test suites
- `pnpm dist:guard`: Assert web dist has no challenge reference dumps
- `pnpm ci`: Run the local CI-equivalent gate set
- `pnpm dev:web` / `pnpm dev:server`: Start a single app
- `pnpm db:start` / `pnpm db:migrate` / `pnpm db:concurrent-indexes` / `pnpm db:studio`: Database helpers
- `pnpm docker:*` / `pnpm deploy:*` / `pnpm env:*`: Deploy helpers
- `cd apps/web && pnpm generate-pwa-assets`: Generate PWA assets
