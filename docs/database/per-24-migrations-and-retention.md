# PER-24 Database Operations

PostgreSQL is the source of truth. Product tables use `timestamptz`; Better Auth's existing timestamp columns remain unchanged for compatibility with the adapter. All private repository operations must derive `owner_id` from the verified server session.

## Migration policy

Run migrations with `pnpm db:migrate`. Production must never use `pnpm db:push`. Generated SQL is reviewed before it is applied to a shared environment, and an applied migration is never edited.

The current chain is:

1. `0000_bizarre_romulus.sql` creates the Better Auth baseline.
2. `0001_opposite_king_cobra.sql` expands the schema, performs the bounded user backfill, and creates the canonical/private tables and initial constraints.
3. `0002_flowery_pride.sql` creates the partial anonymous-user expiry index.
4. `0003_clever_doctor_faustus.sql` installs the owner-first and descending keyset-pagination indexes.
5. `0004_blue_tombstone.sql` applies the final nullability and foreign-key contract after validation.
6. `0005_legal_blue_marvel.sql` applies the final auth/schema compatibility fixes.
7. `0006_bitter_yellow_claw.sql` records the non-transactional feed-item URL index rollout without executing DDL.

Future changes follow expand, backfill/validate, and contract phases. Backfills must be bounded by stable primary-key ranges, record progress, and be safe to restart. A failed deployment keeps the additive schema and rolls application traffic back to the last compatible release. The fix is a new corrective migration, never a rollback of an applied migration.

The feed-item URL lookup index is intentionally a separately executable rollout because Drizzle Kit migrations run transactionally. Run `pnpm db:migrate` first, then execute this separate non-transactional production command:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "feed_item_feed_url_idx" ON "feed_item" USING btree ("feed_id", "item_url");'
```

Drizzle Kit wraps generated migrations in a transaction, so `CREATE INDEX CONCURRENTLY` is intentionally not executable in `0006`. Validate constraints before enforcing them. Restore is reserved for data loss: rehearse the encrypted backup in an isolated database, then apply all later migrations forward.

## Fixture database

With the local PostgreSQL service running, load the representative dataset with:

```bash
pnpm --filter @feedline-monorepo/db db:fixtures
```

The fixture creates one owner, five categories, 100 feeds, 10,000 items, subscriptions, bookmarks, read state, and reading activity. It is deterministic at the ownership and URL level and can be rerun safely; it removes only the fixture owner's rows and fixture feed URLs.

## Retention jobs

Retention jobs are bounded and repeatable. Each job records metrics for selected, deleted, skipped, and failed rows and uses primary-key or timestamp batches.

| Data | Policy |
| --- | --- |
| Anonymous users | Delete unlinked users inactive for 24 hours using server-maintained `last_active_at`; cascades remove all owned rows and Better Auth sessions/accounts. |
| Feed items | Delete items older than 18 months only when no bookmark exists. |
| Fetch attempts | Delete sanitized attempts after 30 days using `finished_at`. |
| Reading activity | Delete events after 90 days using `occurred_at`; export before requested account deletion. |
| Orphan feeds | After item pruning and 30 days without subscriptions, delete the feed and its remaining canonical dependents. |

Jobs must not delete canonical feeds while a subscription exists. Bookmark and read-state rows contain no source-body copy and cascade with their canonical item. Activity stores no body, search query, IP address, user agent, or arbitrary metadata.

When a refresh matches an existing item only through its legacy content fingerprint, the repository keeps that existing row and, in the same transaction as the mutable-field update, promotes its identity to the incoming current identity. This is a one-time compatibility transition for rows written before current identities were available. Exact identity, URL aliases, and current-fingerprint matches retain their existing identity; later refreshes use the promoted current identity without creating duplicates.

## Verification

Run the schema and migration checks with:

```bash
pnpm --filter @feedline-monorepo/db check-types
pnpm exec vitest run --config vitest.unit.config.ts packages/db/src/data-model.test.ts
pnpm exec vitest run --config vitest.integration.config.ts packages/db/src/migrations.integration.test.ts
```

For release validation, run `EXPLAIN (ANALYZE, BUFFERS)` for mixed timelines, feed/category/date filters, keyset cursors, unread counts, bookmarks, and owner-scoped full-text search against the fixture dataset. Store the plans as CI artifacts and confirm the owner-first indexes are used without loading item bodies unnecessarily.
