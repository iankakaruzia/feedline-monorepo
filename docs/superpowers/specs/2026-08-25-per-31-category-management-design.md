# PER-31 Category Management Design

## Status

Approved design for `PER-31`.

## Goal

Allow authenticated users to create, rename, reorder, and reversibly delete personal feed categories from the dashboard while preserving owner isolation, feed assignments, persistence, and accessible feedback.

## Scope

Category management is added to the authenticated dashboard. `Uncategorized` is a fixed destination, is not stored as a category row, and is represented by a `NULL` `subscription.category_id`. It cannot be renamed, reordered, or deleted.

This change does not implement the feed timeline or category filtering UI. It exposes the category state needed by those later features through the existing preferences snapshot.

## Existing Boundaries

- PostgreSQL is the source of truth and Drizzle owns the schema and forward-only migrations.
- Every private operation derives `owner_id` from the verified Better Auth session.
- Categories already have owner-scoped normalized names, dense-position intent, and `pending_delete_at`.
- Preferences already have an owner-scoped revision, optimistic client updates, rollback/retry handling, and a per-owner `BroadcastChannel`.

## Persistence Design

### Names

The API trims the submitted name, rejects empty values, and applies case-insensitive normalization for uniqueness. The display name preserves the trimmed user input. Create and rename reject duplicates owned by the same user and return a user-readable validation error without modifying existing state.

### Ordering

New categories append after the current active category count. Reorder accepts the complete active category ID list and the current preference revision, locks the owner preference row, validates ownership and completeness, temporarily offsets positions to avoid unique-index collisions, then writes dense zero-based positions and increments the revision.

Pending-delete categories are excluded from reads and ordering. Final deletion compacts the remaining active categories in one transaction.

### Reversible deletion

`requestDeleteCategory` validates ownership and marks the category with `pending_delete_at = now() + 10 minutes`. It does not modify subscriptions, allowing undo to restore the category and its assignments. The response returns the active snapshot plus the deleted category's undo deadline.

`undoDeleteCategory` clears `pending_delete_at` only for the current owner and a still-pending category. It returns the active snapshot and increments the preference revision so stale tabs receive a conflict.

An idempotent finalizer selects expired pending categories in bounded batches, locks each owner’s preference/category rows, explicitly updates that owner’s subscriptions to `NULL`, deletes the category, compacts positions, and increments the preference revision. The nullable scalar `subscription.category_id` foreign key applies `ON DELETE SET NULL`, while the composite owner/category foreign key preserves owner/category isolation if a category is deleted outside the finalizer.

## API Design

Extend `packages/api/src/routers/preferences.ts` with protected procedures:

- `createCategory({ revision, name })`
- `renameCategory({ revision, categoryId, name })`
- `requestDeleteCategory({ revision, categoryId })`
- `undoDeleteCategory({ revision, categoryId })`
- `reorderCategories({ revision, orderedCategoryIds })`

All mutations use the same revision conflict response as preference updates. They return a `PreferenceSnapshot`; delete returns the undo deadline in addition to the snapshot. Database errors caused by normalized-name uniqueness are translated to a validation error rather than exposed as raw SQL errors.

The existing `preferences.get` query filters out pending-delete categories. Snapshot revisions remain the single conflict mechanism for scalar preferences and category changes, so category changes in another tab invalidate the same query and display the existing conflict announcement.

## Client Design

The dashboard category section gains:

- A labeled create form with inline validation and preserved input on failure.
- Rename controls with the same validation behavior.
- Existing accessible Move up/Move down controls, limited to active categories.
- Delete confirmation before scheduling deletion.
- A brief undo action tied to the returned deadline.
- A fixed `Uncategorized` row separate from editable category records.

Category mutations use the existing optimistic-query pattern. Failed writes restore the prior snapshot, invalidate the query, expose a retry action, and announce rollback. Successful writes update the cache, clear retry state, announce completion, and notify other tabs over the existing owner channel. Pending deletion is optimistically removed from the active list; undo restores the prior category in its original position using the server snapshot when the request succeeds.

The live region announces saving, saved, rollback, conflict, validation, deletion, and undo outcomes. Confirmation uses a semantic dialog with keyboard focus management and focus restoration. Controls have visible labels and `aria-describedby` error associations.

## Error and Concurrency Behavior

- Empty or duplicate names return `BAD_REQUEST` and leave the current snapshot unchanged.
- A stale revision returns `CONFLICT` with the latest snapshot; the client discards the optimistic state and displays the latest server values.
- Any transactional failure rolls back category, subscription, position, and revision changes together.
- A category cannot be mutated through another owner’s ID, even if the ID is valid.
- Finalization is repeatable: an already finalized or missing category is skipped, and no unrelated owner rows are changed.
- A second tab receives a broadcast after a successful mutation and refetches the current snapshot.

## Verification

Unit tests cover name normalization/validation, active-category snapshots, dense ordering, optimistic create/rename/delete/undo state, and accessible status messages.

Database and HTTP integration tests cover persistence across sessions, duplicate and empty names, cross-owner rejection, revision conflicts, reorder-by-keyboard API behavior, delete/undo assignment preservation, expired finalization to Uncategorized, rollback on failure, and multi-tab invalidation behavior.

Browser tests cover the dashboard create, rename, keyboard reorder, delete confirmation, undo action, validation display, and screen-reader live-region text.

The implementation runs targeted tests first, then type checking, lint, build, and the available integration/e2e suites. The current baseline module-resolution failures for `@feedline-monorepo/feed-ingestion` are tracked separately and are not attributed to this feature.
