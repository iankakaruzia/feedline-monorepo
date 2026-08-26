# Filter Items By Feed And Category Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let authenticated users browse All Items, a category, or an individual feed through efficient owner-scoped keyset queries with consistent counts and URL-backed navigation.

**Architecture:** Extend the existing item-page input with one optional destination filter and include that destination in the opaque cursor. The repository applies the owner and destination predicates before keyset pagination and returns exact scoped counts. TanStack Router owns the dashboard filter in validated search params; TanStack Query keys each filter independently.

**Tech Stack:** TypeScript, PostgreSQL, Drizzle ORM, tRPC, TanStack Router, TanStack Query, React, Playwright, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-26-per-39-filter-items-by-feed-category-design.md`

## Global Constraints

- Every query uses the server-derived `ownerId`.
- Query pages remain bounded and select no article bodies.
- Filter changes reset cursor safely and preserve browser history.
- Empty and error states explain the active scope and next action.
- Existing rows remain visible when a later-page request fails.

---

### Task 1: Filter-Aware Repository Contract

**Files:** `packages/db/src/item-pagination.ts`, `packages/db/src/feed-repository.ts`, and their existing unit/integration tests.

- [ ] Test feed/category filtering, exact scoped counts, owner isolation, empty scopes, pagination boundaries, and cross-filter cursors.
- [ ] Run targeted tests and verify the new expectations fail.
- [ ] Add validated destination inputs, destination-bound cursors, owner/destination SQL predicates, and bounded aggregate counts.
- [ ] Run targeted unit and PostgreSQL integration tests.
- [ ] Verify query plans and add no index unless the existing owner/category/feed and feed-item indexes are insufficient.

### Task 2: tRPC Filter Contract

**Files:** `packages/api/src/routers/ingestion.ts` and `packages/api/src/routers/ingestion-router.test.ts`.

- [ ] Test destination pass-through, ambiguous filter rejection, and invalid cursor mapping.
- [ ] Run the router tests and verify the new expectations fail.
- [ ] Expose the filter-aware repository contract while preserving the plain-language `BAD_REQUEST` cursor error.
- [ ] Run the router tests.

### Task 3: URL-Driven Dashboard Filters

**Files:** `apps/web/src/routes/_auth/dashboard.tsx`, `apps/web/src/components/feed-item-list.tsx`, `apps/web/src/components/navigation-sidebar.tsx`, and web presentation tests.

- [ ] Test active scope labels, named empty states, and stale destination copy.
- [ ] Run the targeted web tests and verify the new expectations fail.
- [ ] Add validated `category` and `feed` search params, filter-aware infinite-query options, exact count display, and sidebar links.
- [ ] Preserve keyboard and responsive behavior.
- [ ] Run web tests and type checks.

### Task 4: Browser Regression Coverage

**Files:** `e2e/feed-list.spec.ts` and focused filter coverage.

- [ ] Cover stale destinations, history recovery, filter switching, empty scopes, filtered pagination, and mobile overflow.
- [ ] Run the focused Playwright tests against the configured app.

### Task 5: Full Verification

- [ ] Run `pnpm lint`.
- [ ] Run `pnpm check-types`.
- [ ] Run `pnpm test:unit`.
- [ ] Run targeted integration tests.
- [ ] Run `pnpm build` and `pnpm dist:guard`.
- [ ] Run relevant Playwright tests and inspect the final diff.
