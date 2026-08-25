# PER-29 Deduplication and Upserts

This document records the persistence contract for [PER-29](https://linear.app/ikro-personal/issue/PER-29/deduplicate-and-safely-upsert-feeds-and-items). It extends the normalized data model in [PER-24](https://linear.app/ikro-personal/issue/PER-24/design-the-normalized-data-model-indexes-retention-and-migrations). PostgreSQL is the source of truth, and every private write derives `owner_id` from the verified server session.

## Feed URL normalization

The repository canonicalizes a feed source URL before it reads or writes `feed.canonical_url`:

1. Trim leading and trailing whitespace.
2. Parse the value with the standard `URL` constructor. A relative value is resolved against the optional source URL; feed source URLs do not supply a base and therefore must be absolute.
3. Accept only `http:` and `https:` URLs.
4. Reject URLs containing a username or password.
5. Remove the fragment, including a fragment that only identifies a page section.
6. Serialize the URL with `URL.toString()`.

The URL parser supplies its standard normalization, including lower-case scheme and host, removal of default HTTP(S) ports, and dot-segment resolution. The canonicalizer does not remove query parameters, sort query parameters, remove a trailing slash, or apply a tracking-parameter policy. Invalid, empty, unsupported, or credential-bearing values return `null`; the feed upsert rejects that result.

The same function canonicalizes optional feed metadata and item URLs. Relative item, site, and icon URLs resolve against the canonical feed URL. `feed.canonical_url` has a database unique constraint, so equivalent serialized URLs resolve to one global feed row before subscription creation.

## Item identity

The parser selects one immutable identity tuple for each entry in this order:

1. A non-empty publisher GUID or Atom ID: `identity_kind = guid`.
2. Otherwise, a non-empty article URL: `identity_kind = url`. The URL is canonicalized before persistence.
3. Otherwise, a fallback fingerprint: `identity_kind = fingerprint`.

The database stores `feed_id`, `identity_kind`, and `identity_value`, with a unique constraint on that complete tuple. The tuple is scoped to a feed, so two feeds may contain the same story without sharing an item row.

### Fingerprint contract

The current fingerprint contract is **v1**. It hashes the following values in order:

1. The title after HTML removal, entity decoding, whitespace collapsing, and trimming.
2. The summary after the same plain-text normalization. A missing value becomes an empty field.
3. The publication instant as `Date.toISOString()`. A missing date becomes an empty field.

The three fields are joined with the single U+001F unit-separator character and hashed with SHA-256. The stored value is the lower-case hexadecimal digest. The v1 payload does not include a literal version prefix; v1 names the exact algorithm and field order. Any change to normalization, field order, delimiter, timestamp serialization, or digest encoding requires a new fingerprint version and a migration or matching strategy that can read both versions.

An absent or changed publication date does not rewrite an existing identity. A later parser change must match the existing row through the alias rules below before it can update content.

## Matching and identity immutability

For a candidate entry, matching is restricted to the candidate's `feed_id` and follows this precedence:

1. Exact `identity_kind` plus `identity_value`.
2. Canonicalized `item_url` equality.
3. Equal fingerprint, but only against an existing row whose `identity_kind` is `fingerprint`.

The exact identity match wins even when a URL or fingerprint points to another row. URL and fingerprint aliases let a new GUID or URL identity converge on an existing item when the source changes identity. The repository inserts the candidate under its selected tuple, finds an alias, deletes only that newly inserted row, and updates the aliased row's mutable fields. This preserves the aliased row's `id`, `identity_kind`, and `identity_value`, along with all state keyed to its `id`.

An existing row never changes its primary key or identity tuple during a refresh. The unique tuple prevents duplicate exact identities; the repository's alias lookup prevents duplicates caused by a changed GUID, equivalent URL spelling, or a fallback identity.

## Mutable fields

An upsert may replace these fields on an existing `feed_item`:

- `title`
- `summary`
- `content_html`
- `author`
- `item_url` after URL canonicalization
- `published_at`

`received_at` remains the original ingest time. The item primary key and identity tuple remain unchanged. Feed display fields (`title`, `description`, `site_url`, and `icon_url`) also refresh on a canonical feed upsert, while feed identity and feed refresh-control fields remain separate from content replacement.

## Duplicate subscriptions

Subscriptions are owner-scoped views of global feeds. The database enforces unique (`owner_id`, `feed_id`). The feed upsert inserts a subscription with `ON CONFLICT DO NOTHING` after resolving the canonical feed.

Consequently, repeated manual additions, duplicate OPML entries, and refreshes with URL variants return the existing subscription. A duplicate attempt does not replace the existing `category_id`, `custom_title`, or `refresh_interval`; explicit subscription-edit operations own those changes. Different owners receive separate subscriptions pointing to the same canonical feed.

## Transaction and concurrency behavior

One feed refresh runs in one database transaction. The transaction:

1. Upserts the global feed on `feed.canonical_url`.
2. Inserts the owner subscription, ignoring an existing owner/feed pair.
3. Takes `pg_advisory_xact_lock(hashtext(feed.id))`.
4. Upserts and alias-matches every parsed item.

The transaction-scoped advisory lock serializes item work for one canonical feed while allowing unrelated feeds to refresh concurrently. PostgreSQL releases the lock at commit or rollback. Unique constraints remain the final protection against duplicate feed, subscription, and exact item rows. A failed refresh rolls back its feed metadata, subscription insert, and item changes together.

Concurrent refreshes for one canonical feed therefore converge on one feed row and one row per resolved item identity. The winner's mutable content may be replaced by the later transaction, but neither transaction creates a second stable item row or removes existing owner state.

## State preservation and deletion boundaries

Read state and bookmarks live in owner-scoped tables keyed by (`owner_id`, `item_id`), not in the fetched content row. Refreshes update content in place and do not touch either table. Reading activity remains append-only and is not rewritten by a content refresh.

Alias resolution preserves state because it keeps the existing item row. If the repository creates a temporary candidate row before discovering an alias, it deletes that candidate rather than the aliased row; state attached to the aliased item remains intact. An item deletion may cascade to its read state, bookmarks, and activity according to the [PER-24 retention and migration policy](./per-24-migrations-and-retention.md). Unsubscribing removes only the owner-scoped subscription and never deletes a still-used canonical feed or its items.

## Verification

The required checks cover identical refreshes, changed content with a stable GUID, unstable GUIDs, URL variants, missing IDs, duplicate subscriptions, state preservation, and concurrent upserts. The database checks are:

```bash
pnpm exec vitest run --config vitest.unit.config.ts packages/db/src/feed-repository.test.ts
pnpm exec vitest run --config vitest.integration.config.ts packages/db/src/feed-repository.integration.test.ts
```

The broader schema and migration checks remain documented in [PER-24 Database Operations](./per-24-migrations-and-retention.md). Any future change to this contract must update the implementation tests and the linked [PER-29 issue](https://linear.app/ikro-personal/issue/PER-29/deduplicate-and-safely-upsert-feeds-and-items).
