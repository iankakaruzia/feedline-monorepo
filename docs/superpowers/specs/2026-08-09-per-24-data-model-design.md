# PER-24 — Data model, indexes, retention, and migration design

Status: Approved design record (implementation intentionally deferred)

## Authority and scope

This document is the decision-complete implementation contract for [PER-24](https://linear.app/ikro-personal/issue/PER-24/design-the-normalized-data-model-indexes-retention-and-migrations). Requirements remain authoritative in Linear: [Core Requirements](https://linear.app/ikro-personal/document/spec-core-requirements-e37981c15449), [Technical Requirements](https://linear.app/ikro-personal/document/spec-technical-requirements-361211e9f2e4), [Persistence, Authentication, and Guest Sessions ADR](https://linear.app/ikro-personal/document/adr-persistence-authentication-and-guest-sessions-a52616a351ef), and [Feed Refresh, Caching, Observability, and Hosting ADR](https://linear.app/ikro-personal/document/adr-feed-refresh-caching-observability-and-hosting-caf54aea754b). Guest fixtures use the [Sample Feed Documentation](https://linear.app/ikro-personal/document/data-sample-feed-documentation-2df150413eed).

This is the first product-data-model change. The current database contains only Better Auth tables, including nullable `user.is_anonymous`; this design adds no code, migration, fixture, repository, or test in PER-24.

PostgreSQL (Neon) is the system of record. `timestamptz` is used for all instants, IDs are UUIDs except existing Better Auth text user IDs, URLs are normalized before persistence, and all write paths derive `owner_id` from the verified server session. The browser never supplies an owner as an authorization claim.

## Model and boundaries

Canonical publisher data is globally shared. Private data is owner-scoped under Better Auth's `user.id`. No v1 materialized unread/count tables, external search service, or per-user item copy exists; counts are query-time aggregates and full-text search is PostgreSQL-only.

| Table | Key fields and constraints | Lifecycle / foreign-key behavior |
| --- | --- | --- |
| `feed` | `id` PK; `canonical_url` unique; display metadata (`title`, `description`, `site_url`, `icon_url`); refresh control-plane fields below; `created_at`, `updated_at` | Global canonical source. A feed is removed only by an administrative purge after it has no subscriptions; cascading to its items then removes their private dependents. |
| `feed_item` | `id` PK; `feed_id` not null; `identity_kind`, `identity_value`; normalized `title`, `summary`, optional `content_html`, `author`, `item_url`, `published_at`, `received_at`; generated `search_document`; unique (`feed_id`, `identity_kind`, `identity_value`) | Global durable content cache. `feed_id → feed.id ON DELETE CASCADE`. The identity tuple is immutable after insert, while parsed presentation/content fields may be refreshed. |
| `feed_fetch_attempt` | `id` PK; `feed_id` not null; `started_at`, `finished_at`, `outcome`, optional `http_status`, `duration_ms`, `response_bytes`, `parsed_count`, `inserted_count`, `updated_count`, `retry_at`, `next_fetch_at`, `correlation_id`, sanitized `error_category` | Immutable operational record; `feed_id → feed.id ON DELETE CASCADE`. It contains no response body, headers, tokens, secrets, or raw untrusted URL. |
| `category` | `id` PK; `owner_id`; `name`; `position`; nullable `pending_delete_at`; `created_at`, `updated_at`; unique (`owner_id`, `name`) and unique (`owner_id`, `position`) | Private organization. `owner_id → user.id ON DELETE CASCADE`; composite unique (`owner_id`, `id`) supports subscription ownership enforcement. |
| `subscription` | `id` PK; `owner_id`, `feed_id`, nullable `category_id`; optional `custom_title`; `refresh_interval`; `created_at`, `updated_at`; unique (`owner_id`, `feed_id`) | Owner's view of a canonical feed. `owner_id → user.id ON DELETE CASCADE`; `feed_id → feed.id ON DELETE RESTRICT`; composite (`owner_id`, `category_id`) → `category(owner_id, id) ON DELETE SET NULL (category_id)`, preventing another owner's category while preserving non-null `owner_id`. Null is the only stored representation of Uncategorized. |
| `item_read_state` | composite PK (`owner_id`, `item_id`); `is_read`, `read_at`, `updated_at` | `owner_id → user.id ON DELETE CASCADE`; `item_id → feed_item.id ON DELETE CASCADE`. One current state per owner/item; an absent row means unread. |
| `bookmark` | composite PK (`owner_id`, `item_id`); `created_at` | Both foreign keys cascade. One saved record per owner/item. A bookmark blocks content pruning. |
| `user_preference` | `owner_id` PK; `layout`, `refresh_interval`, `timezone`, and other scalar UI defaults; `created_at`, `updated_at` | Singleton per owner; `owner_id → user.id ON DELETE CASCADE`. Upsert is the sole write form. |
| `reading_activity` | `id` PK; `owner_id`, `item_id`, `feed_id`; nullable `category_id`; `event_type`, `occurred_at`, `received_at`, optional `duration_ms`, `idempotency_key` | Privacy-minimized append-only analytics; all references cascade except `category_id → category.id ON DELETE SET NULL`. The category reference deliberately represents its historical category at event time when it remains available; analytics must tolerate null after category deletion. |

### Canonical identity and refresh control plane

`feed.canonical_url` is the normalized, validated final feed URL. `feed` also stores `etag`, `last_modified`, `last_checked_at`, `last_successful_fetch_at`, `next_fetch_at`, `retry_at`, `failure_count`, `health`, `lease_token`, `lease_expires_at`, and `likely_permanent_failure_at`. These fields implement the accepted PostgreSQL scheduler/lease/cache decision; a `304` changes freshness fields only, and one active lease per feed is enforced by conditional claim/update rather than a second scheduler table.

Item identity is selected during parsing in this fixed priority: publisher GUID/Atom ID (`guid`), then normalized article URL (`url`), then a stable parser fingerprint (`fingerprint`) of normalized title, normalized summary, and normalized publication instant. Store both the selected kind and value. The unique per-feed tuple prevents re-fetch duplicates while allowing identical stories from different feeds. A missing or revised date never changes an existing identity. Fingerprint inputs and normalization version are deterministic and documented in parser tests when PER-26 is implemented.

`reading_activity.idempotency_key` is a client-generated UUID retained with the event. Enforce unique (`owner_id`, `idempotency_key`), reject a repeated key as a no-op, and use server `received_at` plus client/offline `occurred_at`. Events are only `read`, `unread`, and `reading_duration`; a read-state mutation and its activity insert occur atomically. This permits multi-tab/offline retries without double-counting, while current read state remains idempotent.

## Private-data invariants and operations

- Categories are case-insensitively unique per owner (implement a normalized name unique key), and `position` is a positive, dense ordering per owner. Reorder locks that owner's category rows and renumbers the affected range in one transaction.
- A category delete request sets `pending_delete_at = now() + 10 minutes`, hides the category, and retains its assignments for undo. Undo clears that timestamp. A repeatable finalizer deletes overdue pending categories; the composite FK then uncategorizes subscriptions. There is no sentinel “Uncategorized” category row.
- A subscription cannot reference a category belonging to a different owner: the composite FK is required even if server authorization also validates it.
- Deleting a subscription is private and never deletes its global feed/items. Removing the last subscription only makes the feed eligible for administrative orphan cleanup.
- `item_read_state` and `bookmark` contain no source-body copy. They cascade when an item is removed.
- Item timeline/category membership is always derived by joining the current owner's subscriptions; category membership is not copied to `feed_item`.

### Guest expiry and account conversion

Add `user.last_active_at timestamptz`. Every authenticated request and guest mutation updates it server-side; it is not client-controlled. During expansion, backfill it from `updated_at` (then `created_at`), add a default, and only then make it `NOT NULL`. Likewise backfill existing nullable `is_anonymous` to `false` before making it `NOT NULL DEFAULT false`, because expiry depends on its reliable value. Add a partial purge index on `user(last_active_at) WHERE is_anonymous = true` and run a repeatable server-side job that deletes unlinked anonymous users inactive for 24 hours; cascades remove every private row and Better Auth session/account row.

`onLinkAccount` performs guest conversion in one transaction, locks both owners' private rows, and fails closed before anonymous deletion. Categories transfer first: if target has the same normalized name, retain the target category and remap guest subscriptions; otherwise transfer guest category, allocating positions after existing target categories. Subscriptions then upsert by (`owner_id`, `feed_id`): preserve the registered row unless the guest row has a non-null category/custom title or a more specific refresh interval, in which case those guest values win. Read state merges to `is_read = guest.is_read OR registered.is_read` and takes the latest non-null `read_at`; bookmarks union by their PK; activity moves only when (`target_owner_id`, `idempotency_key`) does not already exist. Preferences remain the registered singleton unless it is still default-valued, in which case the guest singleton replaces it. Update `last_active_at`, commit, then delete the anonymous identity. Canonical feeds/items never move. A transfer error rolls back all remaps and keeps the guest recoverable.

## Indexes and access paths

All access paths are owner-first; repository queries must join/filter on session-derived owner before exposing a canonical item. `btree` is the default; `GIN` is used only for FTS.

| Query / access path | Required index and ordering | Notes |
| --- | --- | --- |
| Owner feed list / subscription lookup | `subscription(owner_id, category_id, feed_id)` and unique (`owner_id`, `feed_id`) | Null `category_id` is the Uncategorized path. |
| Owner category sidebar | `category(owner_id, position)` | Supports ordered navigation and query-time count join. |
| Mixed timeline, newest first | `subscription(owner_id, feed_id)` plus `feed_item(feed_id, published_at DESC NULLS LAST, id DESC)` | Query joins subscriptions to items and uses cursor `(published_at, id)`; rows with null publication dates sort by `received_at` using a separate `feed_item(feed_id, received_at DESC, id DESC)` fallback branch. |
| Feed/category timeline filtering | same two item indexes plus `subscription(owner_id, category_id, feed_id)` | Category filter occurs on subscriptions, never a global item scan. |
| Per-feed item retrieval / ingestion dedup | unique `feed_item(feed_id, identity_kind, identity_value)` | The lookup and insert/upsert use this exact key. |
| Current read state and bulk mutations | `item_read_state(owner_id, item_id)` PK and `item_read_state(owner_id, is_read, updated_at DESC)` | Bulk actions select scoped item IDs from the owner-first timeline then upsert states. |
| Saved list | `bookmark(owner_id, created_at DESC, item_id DESC)` | Enables saved-item keyset pagination and joins to canonical items. |
| Owner-scoped search | `feed_item USING GIN(search_document)` plus `subscription(owner_id, feed_id)` | `search_document` is `to_tsvector` over normalized title and normalized summary only. Join owner subscriptions first; optional feed/category/date filters remain owner-scoped. No body HTML, user query history, or external service is indexed. |
| Fetch due/lease recovery | `feed(next_fetch_at) WHERE lease_token IS NULL` and `feed(lease_expires_at, next_fetch_at)` | The dispatcher uses `FOR UPDATE SKIP LOCKED`, bounded batches, and conditional lease expiry; the expiry comparison to current time remains query-side because PostgreSQL index predicates cannot call `now()`. |
| Attempt diagnostics/retention | `feed_fetch_attempt(feed_id, started_at DESC)` and `feed_fetch_attempt(finished_at)` | Per-feed health view and batched expiry. |
| Activity export/aggregate | `reading_activity(owner_id, occurred_at DESC, id DESC)` and `reading_activity(owner_id, feed_id, occurred_at DESC)` | Supports owner export and source/date aggregation. |
| Guest expiry | partial `user(last_active_at) WHERE is_anonymous = true` | Purge job reads only expirable anonymous identities. |

Counts are calculated at query time with owner-filtered `COUNT(*) FILTER (...)` joins: unread derives from absent/false `item_read_state`, and saved derives from `bookmark`. The list page may fetch a bounded page plus corresponding sidebar counts in one transaction/consistent snapshot. There are no trigger-maintained counters.

## Retention, deletion, and recovery

| Data | Rule | Deletion result |
| --- | --- | --- |
| Unlinked anonymous identity and all owned rows | Purge after 24 hours since server-maintained `last_active_at` | Delete user; foreign-key cascades remove sessions, categories, subscriptions, preferences, state, bookmarks, and activity. |
| Registered private data | Retain until account-data deletion | Delete user; cascades remove all private rows. Canonical data remains unless orphan cleanup later removes it. |
| Canonical items | Daily batch: prune only when `received_at` is older than 18 months and no `bookmark` exists for the item | Delete item; cascades read state, bookmarks (none by eligibility), and activity. Never prune a bookmarked item. |
| Orphan canonical feeds | Daily batch after all items have been pruned and no subscription remains for 30 days | Delete feed; cascades remaining items and attempts. |
| Fetch attempts | Retain immutable, sanitized records for 30 days; batch-delete by `finished_at` | Deletes diagnostics only, never content/current feed health. |
| Reading activity | Retain 90 days; batch-delete by `occurred_at`; account deletion cascades immediately | Retains only analytics fields below; export occurs before requested deletion. |

`reading_activity` stores only owner/item/feed references, nullable category reference, event type, occurred/received timestamps, optional duration, and idempotency key. It stores no article body, search query text, IP address, user agent/device information, or arbitrary metadata. All retention batches are idempotent, ordered, bounded, and observable.

## Forward-only migration and safe-forward recovery

Drizzle migrations are generated, reviewed, and applied forward-only; production never uses `db:push`. A migration is never edited after any shared environment applies it. A failure is recovered by a new corrective migration, not rollback of a deployed migration.

1. **Expand:** add nullable/new tables and additive indexes. Add `last_active_at`; backfill from existing timestamps. Backfill nullable `is_anonymous` to `false`. Add canonical/private tables without destructive constraints.
2. **Backfill and validate:** populate normalized columns in bounded, restartable ID ranges (generated search documents populate from those columns); ensure every owner category reference is valid; create indexes concurrently in a separately executed non-transactional migration where PostgreSQL permits. Record checkpoints and metrics so rerun is safe.
3. **Contract:** after all application reads/writes use the new shape and validation reports zero violations, set `user.is_anonymous` and `user.last_active_at` `NOT NULL`, install ownership/uniqueness FKs and constraints, and enable purge/retention jobs. Do not combine a table rewrite, a backfill, and a blocking index build in one production migration.

If a release fails after expansion, keep the additive schema, revert application traffic to the last compatible release, inspect/checkpoint the backfill, then ship a corrective forward migration. If contract validation fails, leave the column/table permissive, repair data with a separately reviewed migration, and retry validation. Restore is for data loss only: rehearse restoring the encrypted weekly logical backup to an isolated database, then apply later forward migrations; do not overwrite production in place. This follows the [persistence ADR](https://linear.app/ikro-personal/document/adr-persistence-authentication-and-guest-sessions-a52616a351ef) backup policy.

## Required implementation verification

The later implementation must start upgrade tests from the Better Auth-only baseline (`0000_bizarre_romulus.sql`) and must not rely on a fresh database alone.

- Migrate baseline → expanded schema → contract schema; assert existing users gain non-null `is_anonymous=false` and `last_active_at`, all expected constraints/indexes exist, and re-running migrations is a no-op.
- Seed 100 subscriptions for one owner and thousands of canonical items across them, including null dates, duplicate title/body variants, GUID/URL/fingerprint identity cases, and the 19 curated guest feeds/five categories.
- Run `EXPLAIN (ANALYZE, BUFFERS)` with representative keyset cursors for mixed timeline, per-feed filter, category filter, query-time sidebar counts, saved list, and owner-scoped FTS. Confirm owner-first indexes are used and no sequential scan of all `feed_item` rows occurs at fixture scale; retain plans as test artifacts.
- Prove (`feed_id`, `identity_kind`, `identity_value`) upserts deduplicate repeat fetches while allowing equal content from different feeds; verify GUID wins over URL, URL over fingerprint.
- Prove cross-owner category assignment is rejected by the composite FK; nullable category produces Uncategorized; reorder is dense; delete/undo preserves assignment inside 10 minutes and uncategorizes after expiry.
- Prove read/bookmark upserts and activity idempotency are safe under repeated/multi-tab requests; category deletion leaves activity queryable with null category.
- Prove feed/subscription/account deletions have exactly the cascade/restrict results above; prove pruning skips any bookmarked item and removes eligible private dependents.
- Prove guest `last_active_at` changes only server-side, the indexed job removes an inactive guest after 24 hours, and guest A cannot access guest B.
- Prove guest conversion category remapping, duplicate subscription choice, state/bookmark/activity unions, preference rule, and rollback-on-error are atomic in one transfer transaction; prove anonymous deletion runs only after that transaction commits.
- Prove 30-day immutable sanitized-attempt expiry and 90-day activity expiry; inspect a row to confirm prohibited data is absent.

## Explicit non-goals

PER-24 does not implement the Drizzle schema, migration SQL, parsing identity function, scheduler, repositories, fixture generator, background jobs, or tests. Those follow-on work items must implement this contract without adding counters, a search service, or user-owned copies of canonical content in v1.
