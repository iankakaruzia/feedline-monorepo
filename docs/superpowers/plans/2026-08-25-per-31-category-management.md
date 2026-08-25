# Category Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add authenticated category creation, renaming, keyboard/manual reordering, reversible deletion, and persistent owner-scoped synchronization to the Feedline dashboard.

**Architecture:** Extend the existing revisioned `preferences` API instead of creating a second category state system. Category names and ordering remain PostgreSQL-backed; deletion first sets `pending_delete_at`, and an idempotent database finalizer later uncategorizes subscriptions and compacts positions. The dashboard reuses its existing optimistic React Query mutations, rollback/retry behavior, live region, and owner-scoped `BroadcastChannel`.

**Tech Stack:** TypeScript, React 19, TanStack React Query, tRPC, Hono, Drizzle ORM, PostgreSQL, Zod, Vitest, Playwright, Tailwind CSS.

**Spec:** `docs/superpowers/specs/2026-08-25-per-31-category-management-design.md`

## Global Constraints

- PostgreSQL is the source of truth; production uses forward-only Drizzle migrations and never `db:push`.
- Every private server query derives `owner_id` from the verified Better Auth session.
- “Uncategorized” is fixed, non-editable, and represented by `NULL` `subscription.category_id`.
- Reordering must remain available through labeled keyboard-reachable controls; drag-and-drop is not required.
- Destructive deletion must be confirmed, reversible briefly, and must move feeds to Uncategorized after finalization.
- User-visible validation and mutation failures must not expose raw database or stack-trace details.
- Dynamic changes must be announced through an accessible live region and respect visible focus states.
- Preserve the existing repository baseline failure: two unit suites currently cannot resolve `@feedline-monorepo/feed-ingestion`; do not attribute that unrelated failure to this feature.

---

### Task 1: Add category domain validation and client state helpers

**Files:**
- Modify: `packages/api/src/preferences.ts`
- Test: `packages/api/src/preferences.test.ts`
- Modify: `apps/web/src/lib/preferences.ts`
- Test: `apps/web/src/lib/preferences.test.ts`

**Interfaces:**
- Produce `normalizeCategoryName(name: string): { name: string; normalizedName: string }` for server-side validation.
- Produce Zod inputs for category create, rename, delete, undo, and reorder operations, each requiring a nonnegative `revision`.
- Produce client helpers for optimistic category insert, rename, removal, restoration, and active-category ordering without mutating the source snapshot.
- Preserve `PreferenceSnapshot.categories` as active categories only, with `{ id, name, position }` entries.

- [ ] **Step 1: Write failing API validation tests**

Add tests proving that normalization trims display names, compares names case-insensitively, rejects blank names, rejects names longer than the chosen 80-character limit, and accepts ordinary names with internal whitespace preserved. Add tests proving mutation schemas reject missing revisions, invalid UUIDs, and empty names.

- [ ] **Step 2: Run the focused API tests**

Run: `pnpm exec vitest run packages/api/src/preferences.test.ts`

Expected: the new tests fail because the normalization function and category schemas do not exist.

- [ ] **Step 3: Implement the shared API validation**

Implement `normalizeCategoryName` using `trim()` for the display value and a locale-independent lowercase normalization for uniqueness. Export schemas with exact fields:

```ts
categoryRevisionSchema = z.object({ revision: z.number().int().nonnegative() });
createCategorySchema = categoryRevisionSchema.extend({ name: z.string().trim().min(1).max(80) });
renameCategorySchema = categoryRevisionSchema.extend({ categoryId: z.string().uuid(), name: z.string().trim().min(1).max(80) });
categoryIdMutationSchema = categoryRevisionSchema.extend({ categoryId: z.string().uuid() });
reorderCategoriesSchema = categoryRevisionSchema.extend({ orderedCategoryIds: z.array(z.string().uuid()) });
```

Use the normalized value in the router rather than trusting a client-provided normalized name.

- [ ] **Step 4: Write failing client helper tests**

Add tests for optimistic create appending a category, rename preserving position, removal excluding a category, restoration inserting it at its prior position, and order application rejecting unknown IDs. Assert the original snapshot remains unchanged in every case.

- [ ] **Step 5: Implement client helpers**

Add focused pure helpers in `apps/web/src/lib/preferences.ts`. Keep positions dense in returned optimistic snapshots and sort by position before applying a restored category. Do not add a second client cache or persist data in localStorage.

- [ ] **Step 6: Run focused tests and commit**

Run: `pnpm exec vitest run packages/api/src/preferences.test.ts apps/web/src/lib/preferences.test.ts`

Expected: all focused tests pass.

Commit: `git add packages/api/src/preferences.ts packages/api/src/preferences.test.ts apps/web/src/lib/preferences.ts apps/web/src/lib/preferences.test.ts && git commit -m "feat: add category validation and client state helpers"`

### Task 2: Implement transactional category persistence and finalization

**Files:**
- Create: `packages/db/src/category-repository.ts`
- Modify: `packages/db/src/index.ts`
- Test: `packages/db/src/category-repository.test.ts`
- Test: `packages/db/src/category-repository.integration.test.ts`
- Modify: `packages/db/src/schema/data-model.ts` only if generated relation/type adjustments are required

**Interfaces:**
- Produce `createCategoryRepository(database)` with methods:
  - `create(ownerId, name, normalizedName)` returning the inserted category.
  - `rename(ownerId, categoryId, name, normalizedName)` returning the updated category or `null` when not owned/active.
  - `requestDelete(ownerId, categoryId, pendingDeleteAt)` returning the pending category or `null`.
  - `undoDelete(ownerId, categoryId)` returning the restored category or `null`.
  - `finalizeExpired(limit, now)` returning finalized owner/category IDs and counts.
- Every method is owner-scoped and uses the repository’s injected Drizzle database, allowing unit tests to mock transaction boundaries and integration tests to use PostgreSQL.

- [ ] **Step 1: Write repository unit tests for ownership and ordering rules**

Test that create calculates the next active position, ignores pending-delete rows when calculating the append position, and never accepts an owner ID from category data. Test that rename, request delete, and undo update only rows matching both owner and category ID. Test that duplicate normalized names are surfaced as a repository-level unique failure for the API to translate.

- [ ] **Step 2: Run the repository unit tests to verify failure**

Run: `pnpm exec vitest run packages/db/src/category-repository.test.ts`

Expected: the new suite fails because the repository module is absent.

- [ ] **Step 3: Implement category repository writes**

Use transactions for each write. Lock the owner’s `user_preference` row, inserting the default preference if absent, before changing a category so category mutations share the existing revision serialization. Create at `max(active.position) + 1` or zero when no active category exists. Rename and request-delete use owner/category predicates. Undo only clears a non-null `pending_delete_at`.

- [ ] **Step 4: Implement expired finalization**

Select expired pending categories ordered by owner and position with a bounded limit. For each owner transaction, lock the preference row and that owner’s category rows, set matching subscriptions’ `category_id` to `NULL`, delete only expired categories, compact remaining active positions using the same temporary-offset technique as reorder, and increment the preference revision once when at least one category was finalized. Re-running the finalizer must safely skip missing or already-finalized rows.

- [ ] **Step 5: Write integration tests for persistence and finalization**

Add PostgreSQL tests proving category names and order survive a new database client/session, a category can be deleted then undone without losing subscription assignments, an expired category moves all owner subscriptions to `NULL`, remaining positions become dense, another owner’s category cannot be changed, and a failed transaction leaves category, subscription, and revision state unchanged.

- [ ] **Step 6: Run repository tests and commit**

Run: `pnpm exec vitest run packages/db/src/category-repository.test.ts`

Run: `pnpm exec vitest run --config vitest.integration.config.ts packages/db/src/category-repository.integration.test.ts`

Expected: unit tests pass; integration tests require the configured disposable PostgreSQL database and pass when it is available.

Commit: `git add packages/db/src/category-repository.ts packages/db/src/index.ts packages/db/src/category-repository.test.ts packages/db/src/category-repository.integration.test.ts packages/db/src/schema/data-model.ts && git commit -m "feat: persist reversible category lifecycle"`

### Task 3: Add the migration and revisioned tRPC procedures

**Files:**
- Create: the next generated migration file under `packages/db/src/migrations/` and its matching `packages/db/src/migrations/meta/*_snapshot.json` entry via `pnpm --filter @feedline-monorepo/db db:generate`
- Modify: `packages/api/src/routers/preferences.ts`
- Modify: `packages/api/src/preferences.ts`
- Test: `apps/server/src/app.integration.test.ts`
- Test: `packages/db/src/migrations.integration.test.ts`

**Interfaces:**
- Add protected procedures to `preferences`:
  - `createCategory({ revision, name })`
  - `renameCategory({ revision, categoryId, name })`
  - `requestDeleteCategory({ revision, categoryId })`
  - `undoDeleteCategory({ revision, categoryId })`
  - `reorderCategories({ revision, orderedCategoryIds })`
- Each returns a current `PreferenceSnapshot`; delete also returns `{ snapshot, undoUntil }`.
- `preferences.get` returns only categories with `pendingDeleteAt IS NULL` after opportunistic finalization.

- [ ] **Step 1: Add failing HTTP integration tests**

Extend `apps/server/src/app.integration.test.ts` with authenticated requests that assert create, rename, reorder, request-delete, undo, duplicate/empty validation, stale revision conflicts, cross-owner rejection, persistence, and subscription uncategorization after finalization. Use the existing `authRequest` and `sessionCookie` helpers and assert tRPC HTTP status and response shapes.

- [ ] **Step 2: Add failing migration assertions**

Extend `packages/db/src/migrations.integration.test.ts` to assert the latest schema preserves `pending_delete_at`, the category unique constraints, and the composite subscription foreign key’s `ON DELETE SET NULL` behavior. Add a direct delete test proving subscriptions become Uncategorized.

- [ ] **Step 3: Generate and inspect the forward migration**

After the schema reflects the documented composite FK behavior, run:

```bash
pnpm --filter @feedline-monorepo/db db:generate
```

Read the generated SQL and confirm it only changes the intended foreign-key contract. Do not edit prior migrations. If Drizzle does not generate the desired action, add a new corrective SQL migration with explicit `DROP CONSTRAINT` and `ADD CONSTRAINT ... ON DELETE SET NULL` statements, then update migration metadata through the normal generator workflow.

- [ ] **Step 4: Implement revisioned router procedures**

Add shared transaction helpers in `preferences.ts` to insert/default-lock `user_preference`, load the current preference and active categories, compare `revision`, and return the existing `CONFLICT` shape. Translate duplicate database constraint errors and validation failures to `BAD_REQUEST`. Call the repository finalizer before snapshots and category writes. On successful category changes, increment the revision and return the latest active snapshot. Keep all owner IDs sourced from `ctx.ownerId`.

- [ ] **Step 5: Run API and migration verification**

Run: `pnpm exec vitest run packages/api/src/preferences.test.ts`

Run: `pnpm exec vitest run --config vitest.integration.config.ts apps/server/src/app.integration.test.ts packages/db/src/migrations.integration.test.ts`

Expected: new category API and migration tests pass; unrelated baseline feed-ingestion resolution failures remain isolated to the previously observed unit suites if encountered.

- [ ] **Step 6: Commit the API and migration**

Commit: `git add packages/db/src/migrations packages/db/src/migrations/meta packages/api/src/preferences.ts packages/api/src/routers/preferences.ts apps/server/src/app.integration.test.ts packages/db/src/migrations.integration.test.ts && git commit -m "feat: expose revisioned category management API"`

### Task 4: Build the accessible dashboard category manager

**Files:**
- Modify: `apps/web/src/routes/_auth/dashboard.tsx`
- Modify: `apps/web/src/lib/preferences.ts`
- Test: `apps/web/src/lib/preferences.test.ts`
- Test: `e2e/smoke.spec.ts` or create `e2e/categories.spec.ts` if the existing authenticated fixture cannot express the flow

**Interfaces:**
- Consume the five `trpc.preferences` mutations from Task 3 and the pure client helpers from Task 1.
- Keep the existing scalar preference controls and category reorder controls working.
- Add a category manager with fixed Uncategorized presentation, labeled create/rename/delete controls, confirmation, undo state, inline errors, retry, and live announcements.

- [ ] **Step 1: Add failing client behavior tests**

Add pure tests for category mutation status text, optimistic removal/restoration, and validation message selection. Add an e2e test outline that signs in, creates a category, renames it, moves it with the Move up/Move down button, confirms deletion, and activates Undo.

- [ ] **Step 2: Implement category mutation hooks**

In `dashboard.tsx`, define mutation handlers following the existing `updateMutation` and `reorderMutation` pattern: cancel the preferences query, snapshot previous data, apply the pure optimistic helper, restore and invalidate on failure, treat conflicts as latest-server-state refreshes, expose retry for ordinary failures, and set the returned snapshot on success. Use one shared `isSaving` guard so overlapping category and scalar writes cannot submit the same revision concurrently.

- [ ] **Step 3: Implement create and rename controls**

Render a labeled text input and submit button for create. Render a labeled text input or edit form per category for rename. Keep submitted values on failure, connect errors with `aria-describedby`, mark required fields with `aria-required`, and display server validation messages without clearing unrelated form state.

- [ ] **Step 4: Implement reorder and fixed Uncategorized presentation**

Keep explicit `Move up` and `Move down` buttons with disabled boundary states and accessible names containing the category name. Render `Uncategorized` outside the editable category list, without rename/delete/reorder controls. Ensure pending-delete categories disappear from the active list immediately after optimistic mutation.

- [ ] **Step 5: Implement confirmation and undo**

Use a semantic dialog for delete confirmation, move focus into the dialog when opened, restore focus to the triggering delete control on close, and close on Escape without deleting. On successful request-delete, show an undo action with text identifying the category and the server-provided deadline; undo calls `undoDeleteCategory` and refreshes the snapshot. Do not rely on a timeout alone to finalize deletion.

- [ ] **Step 6: Extend announcements and cross-tab synchronization**

Use the existing polite `role="status"` live region for saving, saved, validation, delete scheduled, undo restored, rollback, and conflict messages. Continue ignoring messages from the current `sourceId`; invalidate the preferences query when another tab broadcasts a successful category mutation. Broadcast only after the server confirms success.

- [ ] **Step 7: Run web checks and commit**

Run: `pnpm exec vitest run apps/web/src/lib/preferences.test.ts`

Run: `pnpm --filter web check-types`

Run: `pnpm exec playwright test e2e/categories.spec.ts` when the authenticated browser fixture/database is available.

Commit: `git add apps/web/src/routes/_auth/dashboard.tsx apps/web/src/lib/preferences.ts apps/web/src/lib/preferences.test.ts e2e && git commit -m "feat: add accessible category manager"`

### Task 5: Verify the complete feature and review the change

**Files:**
- Modify: any implementation/test files only if verification exposes a defect
- Review: `docs/superpowers/specs/2026-08-25-per-31-category-management-design.md`
- Review: `docs/database/per-24-migrations-and-retention.md`

**Interfaces:**
- Validate the final branch against PER-31 acceptance criteria and the approved design without adding unrelated feed timeline work.

- [ ] **Step 1: Run targeted complete verification**

Run:

```bash
pnpm exec vitest run packages/api/src/preferences.test.ts apps/web/src/lib/preferences.test.ts packages/db/src/category-repository.test.ts
pnpm exec vitest run --config vitest.integration.config.ts apps/server/src/app.integration.test.ts packages/db/src/category-repository.integration.test.ts packages/db/src/migrations.integration.test.ts
pnpm check-types
pnpm lint
pnpm build
```

- [ ] **Step 2: Run the available end-to-end verification**

Run: `pnpm test:e2e`

Record any failures caused by the known environment or baseline feed-ingestion resolution problem separately from feature failures.

- [ ] **Step 3: Inspect the final diff**

Run: `git diff main...HEAD --check`

Run: `git diff main...HEAD --stat`

Run: `git status --short`

Confirm no generated `dist` artifacts, secrets, unrelated worktree changes, or edits to prior migrations were included.

- [ ] **Step 4: Run the acceptance checklist**

Manually verify duplicate and empty names, keyboard reorder, delete confirmation, undo, expired finalization to Uncategorized, failed-write rollback, second-tab invalidation, and the live-region announcements. Confirm the fixed Uncategorized row cannot be edited.

- [ ] **Step 5: Request review before integration**

Summarize changed files, tests passed, known baseline failures, and any residual database/e2e environment limitations. Do not merge or push without explicit instruction.
