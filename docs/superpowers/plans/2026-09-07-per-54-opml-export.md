# PER-54 — Export subscriptions to OPML with category structure

Linear: https://linear.app/ikro-personal/issue/PER-54/export-subscriptions-to-opml-with-category-structure
Branch: `iankakaruzia/per-54-export-subscriptions-to-opml-with-category-structure` (git worktree)
Design: [`2026-09-07-per-54-opml-export-design.md`](../specs/2026-09-07-per-54-opml-export-design.md)

## Context

PER-53 shipped OPML import and deferred export. Until this lands, a subscription list can come into Feedline but never leave — the half of Core Requirement 15 that makes the product non-lock-in.

The write side needs nothing new. Every field an export wants already exists on `feed` and `subscription`; the work is a serializer, a narrow read, one procedure, and one control.

### Decisions taken

| Decision | Choice |
| --- | --- |
| Placement | **Inline on `/feeds`**, beside the existing import link. No new route. |
| Access | **`protectedProcedure`** — guests may export the curated collection they are reading. |
| Zero subscriptions | **No control at all.** `/feeds` already offers starter packs and import there. |
| Feed name | `customTitle ?? title`, falling back to the canonical URL. |
| `description` | Exported — public feed metadata, and the sample file carries it. |
| Empty categories | Omitted. An outline with no `xmlUrl` beneath it round-trips to nothing. |
| Entry cap | None. `OPML_MAX_ENTRIES` bounds import, where each entry costs a live fetch. |
| Delivery | A tRPC query plus a client-side Blob. The SPA and API are separate origins, so a plain download link would carry no session. |

## Architecture

Five layers, each independently testable:

1. **`serializeOpml`** — pure, in `packages/feed-ingestion`, beside `parseOpml`. Document in, OPML 2.0 string out.
2. **`listSubscriptionsForExport`** — one owner-scoped join in `packages/db/src/feed-repository.ts`, selecting only what belongs in the file.
3. **`buildOpmlExport`** — pure, in `packages/api/src/opml-export.ts`. Rows into an ordered document; names the file.
4. **`opml.export`** — a `protectedProcedure` query in the existing `packages/api/src/routers/opml.ts`.
5. **`ExportOpmlButton`** — one component mounted in both the registered and the guest feed views.

## Steps

1. **Serializer, test-first.** `serialize-opml.test.ts` covers structure, escaping, Unicode, control characters, empty categories, and the two round trips before `serialize-opml.ts` exists. Export `isValidXmlCodePoint` from `xml.ts` rather than writing a second copy.
2. **The read.** `opml-export-repository.integration.test.ts` asserts the exact selected columns, the ordering, pending-delete categories, and owner scoping; then `listSubscriptionsForExport`.
3. **The shaping.** `opml-export.test.ts` covers grouping, ordering, title precedence, the file name and a 600-feed list; then `buildOpmlExport`.
4. **The procedure.** Extend `opml-router.test.ts` for the registered, guest, empty and unauthenticated cases; then `opml.export`.
5. **The round trip.** Extend `opml.integration.test.ts`: import a file, export it, import the export back as nothing but duplicates.
6. **The control.** `opml-export.test.ts` in the web app for the announced message; then `ExportOpmlButton`, mounted in `feeds/index.tsx` and `guest-feeds-view.tsx`.
7. **End to end.** `e2e/opml-export.spec.ts`, including a guest downloading the real curated collection.
8. **Docs.** The design doc, this plan, and a README section under "OPML import".

## Non-goals

- Selecting a subset of feeds to export. The file is the list; a reader who wants less can edit it.
- Any export format other than OPML 2.0.
- Exporting read state, bookmarks or preferences. OPML has no place for them and the acceptance criteria forbid them.
- Scheduled or emailed exports.
