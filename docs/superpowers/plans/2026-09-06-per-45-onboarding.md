# PER-45 — Build dual-path onboarding and helpful empty states

Linear: https://linear.app/ikro-personal/issue/PER-45/build-dual-path-onboarding-and-helpful-empty-states
Branch: `iankakaruzia/per-45-build-dual-path-onboarding-and-helpful-empty-states` (git worktree)
Design: [`2026-09-06-per-45-onboarding-design.md`](../specs/2026-09-06-per-45-onboarding-design.md)

## Context

Feedline's guest path is its best surface: one click seeds nineteen curated feeds and opens a populated dashboard. The registered path — the one a real user takes — was the cold one. Sign-up pushed straight to `/dashboard`, which showed a single dashed box reading "Your reading desk is quiet" and one link to `/feeds`. There was no onboarding route and no record that anyone had been offered one; `grep -ri onboarding` over the repository returned nothing. `/feeds` was worse: for a registered reader with no subscriptions it rendered nothing at all where the list would be.

PER-45 is the last open piece of Workstream 6 and a *design-it-yourself* feature (Design Challenges §1), so the product decisions were agreed before any code.

### Decisions taken

| Decision | Choice |
| --- | --- |
| Onboarding surface | **A route, `/welcome`**, inside `_auth`. Skip, back, forward and deep links become ordinary navigation. |
| Starter-pack catalog | **`data/sample-feeds.json`** — its five categories become the five packs, so onboarding offers what a guest browses. |
| How feeds are added | **Validated and chunked**, reusing the OPML import machinery. Real metadata, real per-feed failures. |
| Feature introduction | **A dismissible checklist** derived from real state. No tour, no modal. |
| Completion | **`user_preference.onboarding_completed_at`**, outside the `revision` conflict protocol. |
| Access | Registered readers only; the mutations are `registeredProcedure`. A guest visiting `/welcome` gets a notice. |

## Architecture

Pure decision logic in `apps/web/src/lib/*.ts` with co-located tests; route components only render. The commit path is shared with OPML import rather than duplicated.

## Step 1 — Persist completion

`user_preference` gains a nullable `onboarding_completed_at` (migration `0014`). `PreferenceSnapshot` carries it, and `preferences.completeOnboarding` sets it only when currently null, taking no revision and bumping none.

## Step 2 — Share the bulk subscribe path

`opml.importChunk`'s body moves to `packages/api/src/bulk-subscribe.ts` unchanged. `opml.importChunk` and the new `onboarding.addFeeds` both delegate. The OPML router and integration tests stay untouched — that is the proof the lift preserved behaviour.

## Step 3 — Catalog and selection

`starter-packs.ts` reads the manifest at build time into five packs, deduplicating exactly as the guest seed does. The guest seed's bare `5` and `19` become named constants, stating the coupling. The checkbox algebra moves from `opml-import.ts` into `feed-selection.ts`; `opml-import.ts` re-exports it so the import screen is unchanged.

## Step 4 — The `/welcome` route

Three derived steps (`report ? … : progress ? … : "choose"`), focus moved to each new step's heading, a chunked commit with a native `<progress>` and a polite live region, and a report using the shared outcome vocabulary. The choose step carries both lanes: pack cards with per-site disclosure, and a feed-address field beside a link to OPML import.

## Step 5 — The redirect

`/dashboard` gains a `beforeLoad` that reads the two queries the shell needs anyway and sends a registered reader with no feeds to `/welcome`. Offered at most once per browser session, so a stale cache or a failed completion can never bounce a reader back.

## Step 6 — Empty states

One `EmptyState` over the `Empty` primitive already in `packages/ui`. `getScopeDetails` splits into three reasons with three answers. `/feeds` gains the state it never had. Search drops its private copy and stops saying "something went wrong".

## Step 7 — Getting-started checklist

Three steps derived from the shell's existing queries, dismissible per owner in `localStorage`, hidden until the reader has a feed and hidden on `/welcome`.

## Verification

Unit, integration and end-to-end as listed in the design document. The eleven existing specs that signed up and expected the dashboard move to a shared `signUpAndSkipOnboarding` helper.

Full `pnpm ci` before completion, plus a manual pass at mobile and desktop widths in both themes.

## Out of scope

OPML export (PER-54), bookmarks (PER-47), digest (PER-50), command palette (PER-48). No redesign of the landing page, sign-up forms, guest seeding or the reader. No server-persisted checklist or onboarding analytics. No new UI primitive.
