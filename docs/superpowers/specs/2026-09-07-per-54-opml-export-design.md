# PER-54 OPML Export Design

This document records the design for [PER-54](https://linear.app/ikro-personal/issue/PER-54/export-subscriptions-to-opml-with-category-structure). It is the second half of the OPML story begun in [PER-53](./2026-09-06-per-53-opml-import-design.md), which shipped import and deferred export. It adds no persistence and changes no existing behavior.

## Goal

A reader can take their subscriptions out of Feedline and give them to any standards-compatible reader, with the categories they organized them into intact — and Feedline can read its own export back as a no-op.

## Layers

| Layer | Module | Responsibility |
| --- | --- | --- |
| Serialize | `packages/feed-ingestion/src/serialize-opml.ts` | Pure. Document in, OPML 2.0 string out. No database, no network. |
| Shape | `packages/api/src/opml-export.ts` | Pure. Rows into an ordered document; names the file. |
| Read | `packages/db/src/feed-repository.ts` — `listSubscriptionsForExport` | One owner-scoped join. |
| Transport | `packages/api/src/routers/opml.ts` — `opml.export` | A `protectedProcedure` query. Holds no state. |
| Present | `apps/web/src/components/export-opml-button.tsx`, `apps/web/src/lib/opml-export.ts` | Fetch on click, hand the browser a file. |

The serializer sits beside `parse-opml.ts` because the two are one contract. Their round-trip test is a single unit test in one package with no database and no network.

## Decisions

### The narrow read is the privacy guarantee

`listSubscriptions` already had most of the fields an export wants, and reusing it was the obvious move. It also returns `health`, `lastSuccessfulFetchAt`, `failureCount`, `likelyPermanentFailureAt` and `errorCategory` — exactly what the acceptance criteria forbid in the file. Reusing it would have made "the export carries no health data" a promise a reviewer has to re-check every time either side changes.

`listSubscriptionsForExport` selects only `title`, `customTitle`, `canonicalUrl`, `siteUrl`, `description` and the category's name and position. It cannot leak health, read state, bookmarks or auth data, because it never asks for them. Adding a column there is a decision to publish it.

### A guest may export

Import is `registeredProcedure`: guests own no feed configuration, so there is nothing for them to import into. Export is the opposite case. It writes nothing, and a guest owns real `subscription` rows — the curated nineteen. So it is a `protectedProcedure`, and the control appears in the guest feed view as well as the registered one.

The reason is the guest experience's whole purpose: someone evaluating Feedline who will never create an account can press Export and get a real file. A feature that only exists behind a sign-up is invisible to the audience guest mode is for.

### Zero subscriptions gets an empty state, not an empty file

The acceptance criteria allow either a valid empty file or a clear empty-state action. `/feeds` already answers the zero-feed case with starter packs and import, so the export control renders nothing until there is something to export. A file with an empty `<body>` would be well-formed and useless.

`ExportOpmlButton` makes that decision once, from `subscriptionCount`, for both the registered and the guest view — the rule cannot drift between them.

### Order is the reader's own order

Rows come back sorted by `category.position`, then by when the subscription was made. Postgres sorts nulls last under `ASC`, so uncategorized feeds land after every named category with no second clause — the same shape `classifyOpmlEntries` produces on the way in, and the same order the sidebar shows.

A category awaiting deletion reads as no category. Its subscriptions still point at it until `finalizeExpired` runs, but the owner has already stopped seeing it, and exporting a name they just deleted would be a surprise.

### Empty categories are omitted

An outline with no `xmlUrl` beneath it is a label with nothing attached. No importer, Feedline's included, creates anything from one, so writing it produces a name that vanishes on the next read. The serializer skips those groups, so the rule lives in one place rather than at each call site.

### Titles, and what else travels

A feed is exported under `customTitle ?? title` — the name the reader gave it, not the publisher's, because the file is a copy of *their* list. A feed's own title can be blank in the wild and a custom title can be saved blank, so the canonical URL is the last name that always exists.

`description` travels: it is public feed metadata, present in `data/sample-feeds.opml`, and it makes the file more useful to whatever reads it next. `iconUrl`, `refreshInterval` and everything else stays behind — OPML has no place for them and they are not what a subscription list is.

### Escaping, and what cannot be escaped

Attribute values escape the five significant characters (`& < > " '`). Non-ASCII text is written as UTF-8 under the declared encoding rather than entity-encoded, so `Café ☕` stays legible in the file.

Tab, line feed and carriage return are written as numeric character references rather than left literal. XML normalizes literal whitespace inside an attribute value to a space before a parser returns it, so a description written with a line break in it would come back with a space instead; a character reference is exempt from that normalization. Element text is unaffected, so the `<head>` uses the plain escaper.

Control characters XML cannot represent are dropped rather than escaped, because there is no legal escape to write them as — `&#7;` is exactly as illegal as a raw bell. `isValidXmlCodePoint` in `xml.ts` already encoded that rule for the parser and is now shared rather than duplicated.

`dateCreated` is RFC 822, not ISO 8601: OPML 2.0 states that all of its date-times conform to RFC 822, and `toUTCString()` is exactly that shape. `data/sample-feeds.opml` uses ISO 8601, but it is a hand-authored fixture governed by its Linear document, not a statement about what Feedline should emit.

### Delivery is a tRPC query, not an HTTP endpoint

The SPA and the Hono server are separate origins with `credentials: true` CORS. A plain `<a href="…/export.opml" download>` would carry no session, and a dedicated Hono route would mean re-implementing session reading, owner scoping and the guest rule outside the procedure tiers that already express them.

So `opml.export` is an ordinary query and the browser turns the response into a download through a Blob. The client calls the vanilla tRPC client rather than the query cache: a download is a one-off, a cached copy would go stale the moment a feed is added, and a cached query would raise the global error toast on top of the message the control already shows.

### No cap on what can be exported

`OPML_MAX_ENTRIES` (500) bounds import, where the cost is a live fetch per feed. Export has no such cost and no such cap. An account past 500 feeds therefore produces a file Feedline itself would refuse to re-import — an asymmetry worth knowing about, but truncating someone's subscription list to preserve a symmetry nobody asked for would be the worse answer.

## Accessibility

The control is a real `<button>` with one name that never changes: renaming it to "Preparing…" would change its accessible name mid-interaction. Progress and outcome are announced instead in an adjacent `role="status"` live region, which names the file and says how many feeds and categories are in it — a reader who cannot see the browser's download shelf still learns what is on its way. It says the download *started*, because nothing on the page observes whether the browser finished writing the file and a reader who cancels a Save As dialog must not be told it completed. Failures land in a `role="alert"` paragraph carrying the server's own message. The button carries a hover state, a `focus-visible` ring, and a 44px minimum hit target.

## Verification

- `packages/feed-ingestion/src/serialize-opml.test.ts` — document shape, escaping, Unicode, dropped control characters, omitted empty categories, and both round trips: a built document through `parseOpml`, and `data/sample-feeds.opml` parsed, serialized and parsed again.
- `packages/api/src/opml-export.test.ts` — grouping, ordering, `customTitle` precedence, the title fallback, the file name, and a 600-feed list.
- `packages/db/src/opml-export-repository.integration.test.ts` — the selected columns, category ordering, pending-delete categories, and owner scoping against Postgres.
- `packages/api/src/routers/opml-router.test.ts` — the procedure for a registered user, a guest, an empty account, and an unauthenticated caller.
- `packages/api/src/routers/opml.integration.test.ts` — **import a file, export it, and import the export back as nothing but duplicates**, against a real database.
- `apps/web/src/lib/opml-export.test.ts` — the announced message.
- `e2e/opml-export.spec.ts` — the download and its announcement, the control's absence at zero feeds for both a stubbed and a genuinely new account, and a guest downloading the real curated collection: nineteen feeds, five categories, no health or read state in the bytes.
