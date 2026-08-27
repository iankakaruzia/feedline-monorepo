# Filter Items By Feed And Category Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let authenticated users browse All Items, a category, or an individual feed through efficient owner-scoped keyset queries with consistent counts and URL-backed navigation.

**Architecture:** Extend the existing item-page input with one optional destination filter and include that destination in the opaque cursor. The repository applies the owner and destination predicates before ordering and pagination, and returns exact counts for the same scope. TanStack Router owns the dashboard filter in validated search params; TanStack Query keys each filter independently so switching destinations starts at the first cursor.

**Tech Stack:** TypeScript, PostgreSQL, Drizzle ORM, tRPC, TanStack Router, TanStack Query, React, Playwright, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-26-per-39-filter-items-by-feed-category-design.md`

## Global Constraints

- Every query uses the server-derived `ownerId`; client-supplied owner IDs are not accepted.
- Query pages remain bounded and select no article bodies.
- Filter changes reset cursor safely and preserve browser back/forward behavior.
- Empty and error states explain the active scope and next action.
- Existing rows remain visible when a later-page request fails.
- Preserve the existing Feedline reading-desk visual language and responsive behavior.

---

### Task 1: Filter-Aware Repository Contract

**Files:**
- Modify: `packages/db/src/item-pagination.ts`
- Modify: `packages/db/src/feed-repository.ts`
- Test: `packages/db/src/feed-repository.integration.test.ts`
- Test: `packages/db/src/item-pagination.test.ts`

**Interfaces:**
- `itemPageInputSchema` accepts `feedId?: string` and `categoryId?: string`, with at most one destination.
- `listItems(ownerId, input)` returns `{ items, nextCursor, itemCount, unreadCount }`.
- Cursor payload encodes the selected destination so a cursor from another filter is rejected.

- [ ] Write failing tests for feed filtering, category filtering, owner isolation, exact scoped counts, stale cross-filter cursors, empty scopes, and pagination boundaries.
- [ ] Run the targeted database and pagination tests and confirm they fail because filtering and counts are absent.
- [ ] Implement schema validation, destination-aware cursor encoding/decoding, SQL predicates, and aggregate counts with bounded list projection.
- [ ] Run the targeted tests and confirm they pass.
- [ ] Verify the existing query-plan integration assertions still cover the owner/category/feed indexes; add a migration only if the plan demonstrates a missing access path.

### Task 2: tRPC Filter Contract

**Files:**
- Modify: `packages/api/src/routers/ingestion.ts`
- Test: `packages/api/src/routers/ingestion-router.test.ts`

**Interfaces:**
- `ingestion.items` accepts the filter-aware `itemPageInputSchema` and preserves the existing invalid-cursor `BAD_REQUEST` contract.

- [ ] Add failing router tests proving filters pass through and malformed or cross-scope cursors return a plain-language `BAD_REQUEST`.
- [ ] Run the router tests and confirm the new expectations fail.
- [ ] Make the smallest router changes needed to expose the repository result and map invalid filter cursors consistently.
- [ ] Run the router tests and confirm they pass.

### Task 3: URL-Driven Dashboard Filters

**Files:**
- Modify: `apps/web/src/routes/_auth/dashboard.tsx`
- Modify: `apps/web/src/components/feed-item-list.tsx`
- Modify: `apps/web/src/components/navigation-sidebar.tsx`
- Test: `apps/web/src/lib/feed-items.test.ts` or the existing web component test location

**Interfaces:**
- Dashboard search state is `{ category?: string; feed?: string }` with validated UUID values and no simultaneous destinations.
- `FeedItemList` receives the active destination from `Route.useSearch()` and passes it to `trpc.ingestion.items.infiniteQueryOptions`.
- Sidebar category and feed labels link to `/dashboard?category=<id>` and `/dashboard?feed=<id>`; All Items links to `/dashboard`.

- [ ] Add failing tests for query-key/filter wiring and scope label/empty-state copy.
- [ ] Run the targeted web tests and confirm they fail.
- [ ] Add route search validation, filter-aware infinite-query options, exact count display, active scope heading/copy, and links using search-param navigation.
- [ ] Keep invalid/deleted destinations usable: show an explanatory empty state with a link back to All Items rather than crashing.
- [ ] Run targeted web tests and the web type check.

### Task 4: Browser Regression Coverage

**Files:**
- Modify: `e2e/feed-list.spec.ts`
- Modify: `e2e/categories.spec.ts` if shared setup is required
- Create or modify: a focused filter e2e spec under `e2e/`

- [ ] Add browser coverage for category/feed switches, empty categories, deleted/stale destinations, browser back/forward, and filtered pagination.
- [ ] Run the focused Playwright tests against the configured app.
- [ ] Confirm accessible labels, active navigation state, loading/error copy, and no horizontal overflow at mobile width.

### Task 5: Full Verification

- [ ] Run `pnpm lint`.
- [ ] Run `pnpm check-types`.
- [ ] Run `pnpm test:unit`.
- [ ] Run targeted integration tests with the configured PostgreSQL environment.
- [ ] Run `pnpm build`.
- [ ] Run `pnpm dist:guard`.
- [ ] Run the relevant Playwright tests.
- [ ] Inspect `git diff` and verify only PER-39 implementation and plan/spec files changed.
