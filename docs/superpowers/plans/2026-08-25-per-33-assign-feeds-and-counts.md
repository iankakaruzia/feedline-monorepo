# Assign Feeds To Categories And Counts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let owners assign subscriptions through a category dropdown and expose efficient owner-scoped feed, category, and total item/unread counts.

**Architecture:** Add a focused database repository that returns a navigation snapshot using aggregate joins over subscriptions, feed items, and the current owner's read state. Add an owner-scoped assignment procedure that updates one subscription atomically and returns the refreshed snapshot; the client updates the existing feed list and invalidates the navigation query. Do not add persisted counters, timeline filtering, or read-state mutations owned by PER-36/PER-39.

**Tech Stack:** TypeScript, Drizzle ORM, PostgreSQL, tRPC, TanStack Query, React, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-08-25-per-33-assign-feeds-and-counts-design.md` (implementation contract captured below from the approved PER-33 approach and Linear requirements).

## Global Constraints

- Count queries are scoped to the current owner/session and avoid fetching item bodies.
- No trigger-maintained or persisted counters; counts are query-time aggregates.
- `NULL subscription.category_id` is the only stored representation of Uncategorized.
- Counts display as `99+` while retaining exact values in accessible text.
- Assignment must reject another owner’s subscription or category without changing data.
- Existing category revision/concurrency behavior remains intact.

---

### Task 1: Add navigation count repository

**Files:**
- Create: `packages/db/src/navigation-repository.ts`
- Create: `packages/db/src/navigation-repository.test.ts`
- Modify: `packages/db/src/index.ts`

**Interfaces:**
- Produces `createNavigationRepository(database).getSnapshot(ownerId)` returning categories and feeds with `itemCount` and `unreadCount`, plus exact total counts.
- Produces `createNavigationRepository(database).assignSubscriptionCategory(ownerId, subscriptionId, categoryId)` returning the updated snapshot or a not-found result.

- [ ] Write failing tests for one owner’s category/feed counts, Uncategorized counts, absent/false read states, and owner isolation.
- [ ] Run `pnpm vitest run packages/db/src/navigation-repository.test.ts` and confirm the new repository is missing.
- [ ] Implement aggregate queries that start from owner subscriptions, join feed items, left join only the owner’s read-state rows, select no body/content columns, and map exact PostgreSQL counts to numbers.
- [ ] Implement assignment with owner and subscription predicates plus category ownership validation in a transaction; use `NULL` for Uncategorized.
- [ ] Run the focused repository tests and inspect generated SQL for owner-first predicates and aggregate joins.

### Task 2: Expose API procedures

**Files:**
- Modify: `packages/api/src/routers/ingestion.ts`
- Create or modify: `packages/api/src/navigation.ts`
- Create or modify: `packages/api/src/routers/ingestion.test.ts`

**Interfaces:**
- Adds protected `ingestion.navigation` query with no client owner argument.
- Adds protected `ingestion.assignCategory({ subscriptionId, categoryId })` mutation, where `categoryId` is nullable.

- [ ] Write failing API tests for authenticated owner derivation, assignment success, Uncategorized assignment, cross-owner rejection, and returned count snapshot.
- [ ] Run the focused API tests and confirm the procedures are unavailable.
- [ ] Wire the database repository into the router, validate UUID inputs, translate missing/foreign resources to `NOT_FOUND` or `BAD_REQUEST`, and preserve exact counts in the response.
- [ ] Run focused API tests plus existing preference/subscription tests.

### Task 3: Add dashboard dropdown and accessible count presentation

**Files:**
- Modify: `apps/web/src/routes/_auth/dashboard.tsx`
- Modify: `apps/web/src/lib/preferences.ts` if shared optimistic snapshot helpers are needed
- Create or modify: `e2e/categories.spec.ts`

**Interfaces:**
- Feed rows render a labeled `Category for <feed name>` select with every active category and `Uncategorized`.
- Navigation/count data renders exact totals for assistive technology while visible badges cap at `99+`.

- [ ] Extend browser coverage for assigning, reassigning, and unassigning a feed, and assert the accessible exact count text and capped visual label.
- [ ] Run the targeted browser test to verify the new controls/assertions fail before implementation.
- [ ] Load preferences and navigation in parallel, render category options from active preferences, submit assignment mutations, optimistically update the feed row, and invalidate both queries on success or rollback on failure.
- [ ] Keep empty categories visible with an explanatory zero-count state; do not add item browsing or read/unread controls.
- [ ] Run the targeted browser test and existing category flow.

### Task 4: Verify query plans and full quality gates

**Files:**
- Modify: `packages/db/src/migrations.integration.test.ts` if a query-plan assertion belongs with existing database verification
- Modify: `docs/superpowers/specs/2026-08-25-per-33-assign-feeds-and-counts-design.md` only if implementation decisions need recording

- [ ] Add integration coverage for reassignment, deletion/undo preservation, large counts, concurrent assignment behavior, and owner isolation using existing database fixtures.
- [ ] Run targeted unit/API/integration/e2e tests.
- [ ] Run `pnpm check-types`, `pnpm lint`, and `pnpm build`.
- [ ] Run available `EXPLAIN (ANALYZE, BUFFERS)` checks against the 100-feed fixture and confirm no item-body fetch or unscoped feed-item scan is introduced.
- [ ] Report pre-existing `@feedline-monorepo/feed-ingestion` baseline failures separately from PER-33 results.
