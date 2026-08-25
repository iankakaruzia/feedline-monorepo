# PER-33 Feed Assignment And Counts Design

## Status

Approved implementation direction.

## Scope

Each owner subscription has one nullable category assignment. The dashboard exposes assignment with a per-feed category dropdown. Navigation data exposes exact item and unread counts per feed, per active category, Uncategorized, and the owner total. Timeline browsing, filtering, and read/unread mutations remain in PER-36 and PER-39.

## Data Flow

The database computes counts at query time from owner subscriptions joined to canonical feed items and left-joined owner read-state rows. The query selects metadata and aggregates only; it never selects item bodies. Uncategorized is represented by `NULL subscription.category_id`. Assignment updates the owner-scoped subscription and category ownership is enforced by the existing composite foreign key and server predicates.

The API derives `ownerId` from the protected session. `ingestion.navigation` returns the navigation snapshot. `ingestion.assignCategory` accepts a subscription ID and nullable category ID, performs the scoped update, and returns the refreshed snapshot so reassignment cannot leave count caches stale.

## Client Behavior

The dashboard fetches preferences and navigation in parallel. Each feed row has a visible label and select. Assignment uses the mutation result to replace the navigation cache and refresh the subscription list; failures restore the prior row and invalidate both queries. Active categories remain visible even with zero feeds or zero items. Visible count labels cap at `99+`; an accessible description retains the exact count.

## Verification

Test owner isolation, category and Uncategorized aggregation, unread semantics for absent and false read-state rows, reassignment, large counts, concurrent writes, and category delete/undo preservation. Run query-plan checks on the existing large fixtures and the repository quality gates. Existing feed-ingestion module-resolution failures are baseline failures and must be reported separately.
