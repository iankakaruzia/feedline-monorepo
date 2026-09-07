# PER-45 Onboarding and Empty States Design

This document records the design for [PER-45](https://linear.app/ikro-personal/issue/PER-45/build-dual-path-onboarding-and-helpful-empty-states). It reuses the import machinery from [PER-53](./2026-09-06-per-53-opml-import-design.md) and the guest migration from [PER-44](./2026-09-06-per-44-guest-conversion-design.md), and adds no new persistence rules beyond one nullable column.

## Goal

A new account is the coldest surface in Feedline. A guest arrives at a populated dashboard of nineteen curated feeds; someone who actually signs up arrives at an empty box. This closes that gap from both ends: onboarding that gets a reader to real content in under a minute, whichever kind of reader they are, and empty screens that explain themselves when the reader chooses to stay empty.

## Layers

| Layer | Module | Responsibility |
| --- | --- | --- |
| Catalog | `apps/web/src/lib/starter-packs.ts` | Pure. Reads the curated manifest into five packs at build time. No network. |
| Selection | `apps/web/src/lib/feed-selection.ts` | Pure. The group/entry checkbox algebra, shared with OPML import. |
| Onboarding logic | `apps/web/src/lib/welcome.ts` | Pure. Pack-to-entry mapping, progress copy, and the rule for who is offered onboarding. |
| Commit | `packages/api/src/bulk-subscribe.ts` | Resolves category names and runs the import pool. Serves both routers. |
| Transport | `packages/api/src/routers/onboarding.ts` | One `registeredProcedure`, `addFeeds`. Completion lives on `preferences`. |
| Present | `apps/web/src/routes/_auth/welcome.tsx` | Three steps: choose, adding, report. |
| Empty states | `apps/web/src/components/empty-state.tsx` | One shape for every empty screen. |
| Next steps | `apps/web/src/lib/getting-started.ts` | Pure. Derives three steps from state the shell already holds. |

## Decisions

### A route, not a modal or an in-place state

`/welcome` lives inside `_auth`, so skipping, going back, going forward and deep-linking are ordinary navigation rather than bespoke state, and the guard, shell, skip link and account menu come for free. The sidebar's own empty state stays visible beside the picker, which is a small argument for the change the reader is about to make.

A modal was rejected on the brand guidance's own terms — *don't use modals for routine actions* — and would have needed a Dialog primitive the design system does not yet ship. Expanding the dashboard's empty state in place was the closer call: it needs no new route, but it gives back nothing to navigate between, and it puts a five-pack picker in a column sized for a reading list.

### The starter packs are the guest collection

`data/sample-feeds.json` already defines nineteen feeds across five categories, is authoritative in Linear, and is what a guest browses. Its categories become the packs, so a newcomer who takes everything ends up with the collection the guest experience already stands behind, and the two never drift.

Writing a richer catalog would have meant authoring a Linear document first, per `REFERENCE.md`, and then maintaining feed definitions in two files. The manifest's `edgeCases` array is ignored: it exists to exercise OPML import and contains a deliberately dead URL.

Pack descriptions are code, not manifest data. They describe an interest to a newcomer rather than defining a feed, so they are copy.

### Starter feeds are validated, not seeded

The guest path seeds in one transaction with no network and lets the refresh job fill in. Onboarding does not. Every selected feed goes through `createSubscriptionService().subscribe()` — the same path a hand-typed URL takes — so titles are real, a dead curated feed is reported rather than silently stored, and the report can distinguish added from duplicate from failed.

The cost is seconds instead of milliseconds, paid against a progress bar. Seeding would have been faster and dishonest: the acceptance criterion asks for a failed feed to be handled, and a seed has nothing to report.

### One implementation of the commit

`opml.importChunk` already did exactly what onboarding needs. Rather than duplicate it or call it from a non-OPML flow, its body moved to `bulk-subscribe.ts` and both routers delegate. The OPML router and integration tests were left untouched, which is what proves the lift changed no behaviour — including the acceptance assertion of **19 added, 5 duplicates, 1 dead feed**.

### Completion is a column, and deliberately outside the revision protocol

`user_preference.onboarding_completed_at` is nullable and only ever moves from null to a timestamp. "Intentionally empty" has to survive a reload, so it cannot be inferred from the feed count.

Every other write to that row is guarded by `revision` optimistic concurrency, because two tabs reordering categories genuinely conflict. Completion cannot: both tabs want the same outcome. So `completeOnboarding` takes no revision and bumps none — invalidating a revision another tab is holding for an optimistic category update would be a cost with no benefit.

### Who is offered onboarding, and how often

A reader is sent from `/dashboard` to `/welcome` when they are registered, have no subscriptions, and have not already finished or skipped. A converted guest arrives with their subscriptions migrated, so the feed count keeps them out with no rule of its own.

The guard sits on `/dashboard`, not on the `_auth` layout whose `beforeLoad` runs on every authenticated navigation. It reads two queries the shell loads anyway, through `ensureQueryData`, so it warms the cache rather than adding a request. A failed request renders the dashboard rather than guessing.

It is also offered **at most once per browser session**, recorded per owner in `sessionStorage` with an in-memory fallback. The server flag is what makes a skip stick across visits, but it cannot be the only guard: the guard reads a cached snapshot, and if recording completion ever failed there would be nothing to stop the dashboard bouncing the reader straight back into onboarding they just left. This was a real defect found by the end-to-end tests, not a hypothetical.

### Three empty reasons, not one

`getScopeDetails` used to answer an empty dashboard with *"Add a feed to start collecting articles"* whether or not the reader had feeds. A reader whose subscriptions simply had not been fetched yet was told to do something they had already done.

They are now three situations with three answers:

- **nothing subscribed** — points at the starter packs and at adding a feed;
- **subscribed, nothing fetched** — explains that articles arrive as each site is checked;
- **filter matched nothing** — offers the way back to everything.

### The checklist is not a tour

Three next steps in the application shell — follow sites, group them into categories, pick a layout — each derived from state the shell already holds, so the list ticks itself off as the reader works and can never claim they have not done something they have. It takes no focus, blocks nothing, removes itself when complete, and is dismissible.

It waits until the reader has a feed, because before that the empty states are already saying what to do, and it stays off `/welcome`, where onboarding is giving its own guidance.

## Reused, not rebuilt

- `runOpmlImport` — origin-serialized queues, a pool of three, retry-once on `rate_limited`. It was already generic over `{ feedUrl, categoryId }[]` plus a subscribe callback.
- `categoryRepository.resolveCategoriesByName` — creates the pack's category under the same position and revision rules a hand-created one obeys.
- `createSubscriptionService().subscribe()` and the `added` / `duplicate` / `failed` / `rate-limited` outcome vocabulary, including its already user-facing messages.
- The `Empty` primitive in `packages/ui`, which shipped and was used nowhere.
- `feed-selection.ts`, extracted from `opml-import.ts` so packs of feeds and categories of feeds share one selection model.

## Accessibility

Each step is a `<section aria-labelledby>` whose heading takes focus when it replaces the previous step. Progress is a native `<progress>` plus a visually hidden polite live region. Pack disclosure is a native `<details>`, so its expanded state is announced without ARIA. Every checkbox names the pack or site it controls. Checklist state pairs an icon with visually hidden text rather than resting on colour. Dismissing the checklist hands focus to the shell heading rather than dropping it.

## Verification

- `apps/web/src/lib/starter-packs.test.ts` — the catalog, pinned to the same five categories and nineteen feeds the guest seed asserts.
- `apps/web/src/lib/feed-selection.test.ts` — the shared algebra, including immutability.
- `apps/web/src/lib/welcome.test.ts` — pack-to-category mapping and who is offered onboarding.
- `apps/web/src/lib/onboarding-visit.test.ts` — the once-per-session guard, including when storage throws.
- `apps/web/src/lib/getting-started.test.ts` — step derivation and dismissal scoping.
- `apps/web/src/lib/feed-items.test.ts` — the three empty reasons; this helper previously had no coverage.
- `packages/api/src/routers/onboarding.integration.test.ts` — completion is idempotent, owner-scoped, guest-closed, and leaves `revision` alone; packs create categories; a dead feed is reported without failing the pack.
- `e2e/onboarding.spec.ts` — the redirect and its two exemptions, pack selection, per-site deselection, the report, the failure report, keyboard completion, focus movement, direct URL, the OPML path, skip, and back/forward.
