# PER-31 Final Fix Report

Date: 2026-08-25

## Findings Fixed

1. The server undo window is now exactly 10 minutes. The API deadline, client copy, e2e assertion, and server integration assertion agree.
2. The Drizzle source keeps the composite owner/category foreign key as `NO ACTION` because Drizzle cannot represent PostgreSQL column-specific `SET NULL (category_id)`. The nullable scalar category foreign key remains `SET NULL`; migration 0007 is documented as the forward corrective migration that preserves `owner_id`. Generated metadata now matches the supported source representation and no new contradictory migration was generated.
3. Undo now requires `pending_delete_at > current time`. The predicate is evaluated while holding the owner preference row lock, so undo and finalization serialize without restoring an expired category.
4. Duplicate and known category validation failures remain `BAD_REQUEST`. Unexpected repository, finalizer, and database failures now become a generic `INTERNAL_SERVER_ERROR` without raw error details.
5. Category creation locks the owner category rows, temporarily offsets positions, compacts active rows densely, reserves pending rows after the active range, and inserts at the active count. This prevents unique-position collisions and keeps active order dense after pending deletion.
6. Added direct regressions for cross-tab message filtering, expired undo behavior, unexpected error sanitization, and create-after-pending ordering. Existing integration and browser coverage exercises reconciliation, owner isolation, finalization, and the end-to-end category flow.

## Verification

- Focused unit tests: 4 files, 29 tests passed.
- Full unit suite: 26 files, 198 tests passed.
- Focused integration suite: 3 files, 37 tests passed.
- Typecheck: `pnpm check-types` passed for all workspace projects.
- Targeted Biome check: passed for all changed source files.
- Build: `pnpm build` passed for server, web, and feed-ingestion.
- E2E: `pnpm test:e2e`, 15 tests passed.
- Drizzle generation: reported no schema changes after source/metadata alignment.
- `git diff --check`: passed.

## Concern

The repository-level `pnpm lint` script fails before processing files because the root Biome configuration excludes `**/.worktrees`, and this checkout is under that path. The changed source files were checked explicitly and passed Biome. The build emitted an existing tsdown deprecation warning for `noExternal`; it did not fail the build.
