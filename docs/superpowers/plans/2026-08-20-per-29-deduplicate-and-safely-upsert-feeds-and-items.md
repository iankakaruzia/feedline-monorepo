# PER-29 Deduplicate and Safely Upsert Feeds and Items Implementation Plan

**Goal:** Deduplicate canonical feeds and safely refresh feed items without losing stable identity or user state.

**Architecture:** Canonicalize feed URLs before persistence, use PostgreSQL conflict-safe upserts, and match items by exact identity, canonical item URL, then fallback fingerprint. Existing item IDs and identity tuples remain stable during fallback matches.

**Spec:** PER-29 and the approved PER-24 data-model design in Linear.

## Tasks

1. Add canonical URL normalization and align parser fingerprints with the PER-24 contract.
2. Add an indexed, transactional feed/subscription/item repository.
3. Add forward migration and integration tests for duplicate, refresh, state-preservation, and concurrent-upsert behavior.
4. Document canonicalization, identity precedence, alias matching, and transaction guarantees.
