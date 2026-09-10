# PER-73 — Give uncategorized feeds a real reading destination

Linear: https://linear.app/ikro-personal/issue/PER-73/give-uncategorized-feeds-a-real-reading-destination
Branch: `iankakaruzia/per-73-give-uncategorized-feeds-a-real-reading-destination` (git worktree)
Design: [`2026-09-09-per-73-uncategorized-destination-design.md`](../specs/2026-09-09-per-73-uncategorized-destination-design.md)

## Context

PER-39's item query takes a feed **or** a category, so "no category" could not be asked for and fell back to the whole library. The sidebar's Uncategorized was a `<details>` disclosure — counts with nowhere to go. PER-50's digest had to point its uncategorized section at All Items and say so.

No schema change and no migration: this is a contract and presentation change end to end.

### Decisions taken

| Decision | Choice |
| --- | --- |
| Contract shape | **A third optional field**, `uncategorized: true`, carried under one name from URL to cursor. Not a discriminated union — that rewrites every call site. |
| Never false | `z.literal(true)`. A false one would be a second spelling of All Items, which the cursor fingerprint has to tell apart. |
| The rule's home | **One exported shape and refinement**, shared by the four schemas that stated it separately. |
| Predicate meaning | **"Not filed into a live category"** — null, or pointing at a missing or pending-delete one. The same sentence `buildNavigationSnapshot` says, so the list matches the count above it. |
| Predicate's home | **`item-scope.ts`**, imported by both repositories. `refresh_repository`'s inline copy is gone. |
| Cursor | Carries the flag, defaulting to `false` so older cursors still decode. |
| Sidebar | **The same `<Link>` + feed list a category is.** The disclosure goes; `aria-current` is added to both. |
| Empty state | **"Nothing is waiting to be filed"** — true whether everything is filed or nothing is followed. |
| Digest | The special case goes. "See all" and the rows both point at the destination. |
| Reach | Command palette and `/search` filter included; README notes the choice. |

## Architecture

| Layer | Module |
| --- | --- |
| Contract | `packages/db/src/item-pagination.ts` — `destinationFields`, `hasAtMostOneDestination`, the cursor field |
| Scope | `packages/db/src/item-scope.ts` — `buildItemScopePredicate` (new home) |
| Persist | `packages/db/src/feed-repository.ts` — cursor fingerprint and the four destinations |
| Persist | `packages/db/src/refresh-repository.ts` — `RefreshScope`, now using the shared predicate |
| Search | `packages/db/src/item-search.ts` — input shape and `fingerprintSearchScope` |
| Transport | `packages/api/src/refresh.ts`, `routers/ingestion.ts` |
| Present | `apps/web/src/routes/_auth/dashboard*.tsx`, `lib/feed-items.ts`, `lib/use-refresh.ts`, `components/navigation-sidebar.tsx`, `components/feed-item-row.tsx`, `components/digest-section.tsx` |
| Reach | `apps/web/src/lib/command-actions.ts`, `components/command-palette.tsx`, `lib/search-filters.ts`, `components/search-filter-bar.tsx`, `routes/_auth/search.tsx` |

## Verification

`pnpm lint`, `pnpm check-types`, `pnpm test:unit`, `pnpm test:integration`, `pnpm build`, `pnpm dist:guard`, and `pnpm test:e2e`.

New coverage is listed in the design document's Verification section.
