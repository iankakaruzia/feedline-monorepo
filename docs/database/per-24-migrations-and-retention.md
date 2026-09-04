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
8. `0007_set_category_subscription_delete_null.sql` applies PostgreSQL's column-specific `ON DELETE SET NULL (category_id)` corrective action to the subscription composite category FK.
9. `0008_validate_subscription_owner_category_fk.sql` validates the corrected subscription composite category FK in a later migration.
10. `0009_blushing_bishop.sql` records the non-transactional category pending-delete index rollout without executing DDL.
11. `0010_steep_korg.sql` and `0011_rename_layout_standard.sql` apply the reading-layout preference changes.
12. `0012_sticky_wind_dancer.sql` installs the `unaccent` extension and the `public.feedline_search` text search configuration, then drops the `simple` search document and its index.
13. `0013_familiar_nehzno.sql` adds the weighted `feed_item.search_vector` generated column and records the non-transactional GIN index rollout without executing DDL.

Because 0012 creates an extension and a text search configuration, `pnpm db:push` can no longer produce a working schema even in development. Use `pnpm db:migrate` everywhere.

0013 rewrites `feed_item` under an `ACCESS EXCLUSIVE` lock, because PostgreSQL rewrites a table when a stored generated column is added. Schedule it in a maintenance window: reads and ingestion block for the duration. Measured cost is 4.8 seconds for 100,000 items carrying full `content_html` bodies, roughly 48 microseconds per row, so the fixture volume finishes in well under a second. It is a rewrite alone — the GIN index build is deliberately deferred to the non-transactional rollout below, so this does not combine a rewrite with a blocking index build. Should `feed_item` ever outgrow an acceptable window, the alternative is a plain `tsvector` column with a bounded backfill and a write trigger; that trades one scheduled lock for a permanent consistency risk, so it belongs to a data-model revision rather than a search change.

Future changes follow expand, backfill/validate, and contract phases. Backfills must be bounded by stable primary-key ranges, record progress, and be safe to restart. A failed deployment keeps the additive schema and rolls application traffic back to the last compatible release. The fix is a new corrective migration, never a rollback of an applied migration.

Drizzle's source representation intentionally leaves `subscription_owner_category_fk` at `NO ACTION` because its composite `onDelete` option applies to every local column and cannot represent PostgreSQL's column-specific `SET NULL (category_id)`. The nullable scalar `subscription_category_id_category_id_fk` remains `SET NULL` in source, and migration 0007 is the explicit database corrective contract that preserves `owner_id` while uncategorizing on category deletion. Do not generate a follow-up migration that replaces the corrective constraint with all-column `SET NULL`.

The feed-item URL lookup, category pending-delete, and search-vector indexes are intentionally separately executable rollouts because Drizzle Kit migrations run transactionally. Run `pnpm db:migrate` first, then execute the current validated, non-transactional production script:

```bash
pnpm db:concurrent-indexes
```

`IF NOT EXISTS` only prevents a duplicate-name error; it does not prove that the existing index is valid or has the required definition. The rollout script creates each index concurrently when needed and then runs executable postcondition checks. Each statement is sent on its own connection round trip: node-postgres uses the simple query protocol for a multi-statement string, and that is an implicit transaction block, which `CREATE INDEX CONCURRENTLY` forbids. It must complete without error, confirming `indisvalid = true` and the expected `pg_get_indexdef` value for each index; otherwise the rollout is not complete.

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE
  index_is_valid boolean;
  index_definition text;
BEGIN
  SELECT i.indisvalid, pg_get_indexdef(i.indexrelid)
  INTO index_is_valid, index_definition
  FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'feed_item_feed_url_idx';

  IF NOT FOUND OR NOT index_is_valid OR index_definition <> 'CREATE INDEX feed_item_feed_url_idx ON public.feed_item USING btree (feed_id, item_url)' THEN
    RAISE EXCEPTION 'feed_item_feed_url_idx is missing, invalid, or has an unexpected definition: %', index_definition;
  END IF;
END $$;
SQL
```

The category index postcondition must match `CREATE INDEX category_pending_delete_idx ON public.category USING btree (pending_delete_at) WHERE (pending_delete_at IS NOT NULL)`, and the search index postcondition must match `CREATE INDEX feed_item_search_vector_idx ON public.feed_item USING gin (search_vector)`.

If the postcondition reports a problem, an operator must review the result before making a corrective change:

1. **Missing:** Confirm that the production database and schema are the intended targets, then rerun `pnpm db:concurrent-indexes`. Do not mark the rollout complete until the postcondition passes.
2. **Invalid:** Stop the index rollout and inspect active index creation and database logs. After operator review confirms that no valid replacement is being built, run `DROP INDEX CONCURRENTLY public.feed_item_feed_url_idx;`, then rerun `pnpm db:concurrent-indexes` and verify the postcondition.
3. **Mismatched definition:** Compare `pg_get_indexdef` with the required definition and investigate the unexpected index before changing it. After operator review confirms it is safe to replace, run `DROP INDEX CONCURRENTLY public.feed_item_feed_url_idx;`, then rerun `pnpm db:concurrent-indexes` and verify the postcondition.
4. **Search index failure:** Owner-scoped search falls back to a sequential scan over the owner's items without `feed_item_search_vector_idx`, so results stay correct but miss the latency budget. Review only that index and its active build. After operator review confirms it is safe to replace, run `DROP INDEX CONCURRENTLY public.feed_item_search_vector_idx;`, then rerun `pnpm db:concurrent-indexes` and verify its postcondition.
5. **Category index failure:** Review only `category_pending_delete_idx` and its active build. After operator review confirms it is safe to replace, run `DROP INDEX CONCURRENTLY public.category_pending_delete_idx;`, then rerun `pnpm db:concurrent-indexes` and verify the category postcondition. Do not remove or rebuild `feed_item_feed_url_idx` for a category index failure.

Do not add the index to `0006` or wrap the rollout in a transaction. Drizzle Kit wraps generated migrations in a transaction, so `CREATE INDEX CONCURRENTLY` remains intentionally separate. Validate constraints before enforcing them. Restore is reserved for data loss: rehearse the encrypted backup in an isolated database, then apply all later migrations forward.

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
