# PER-49 — Add manual and scheduled refresh controls

Linear: https://linear.app/ikro-personal/issue/PER-49/add-manual-and-scheduled-refresh-controls
Branch: `iankakaruzia/per-49-add-manual-and-scheduled-refresh-controls` (git worktree)
Design: [`2026-09-07-per-49-refresh-controls-design.md`](../specs/2026-09-07-per-49-refresh-controls-design.md)

## Context

PER-25 built the ingestion engine and PER-34 exposed feed health. This is the reader's half of it: Core Requirement 16.

It also repairs a defect those two left behind. `user_preference.refresh_interval` has been written by the `/feeds` dropdown since PER-31, but scheduling read `subscription.refresh_interval`, which no code path ever wrote — so the setting did nothing and every feed ran on the `1800` column default.

### Decisions taken

| Decision | Choice |
| --- | --- |
| Manual refresh | **Fetches inside the request** via the same `runRefreshJob` the schedule uses, with `feedIds` set. Not a queue. |
| Chunking | **Four feeds per request**, client-driven, sharing `chunkEntries` with OPML import. Server caps at eight. |
| Scope | **Whatever the list is showing** — one control in the item-list header reading the destination it already holds. |
| Interval source | **`user_preference`**, joined through `subscription`. `subscription.refresh_interval` is dropped. |
| Interval change | **Recomputes `feed.next_fetch_at`** for the reader's feeds, skipping rows in a retry backoff. |
| Manual vs. backoff | Marking due **clears `retry_at`**. Recovering a dead feed is the point of pressing refresh on it. |
| New items | **A banner that waits.** A refresh the reader pressed inserts instead, since they are looking at the answer. |
| Poll cadence | **The chosen interval**, none on manual only. A hidden faster cadence would make "Every hour" untrue. |
| Guests | **May refresh, may not configure**, following the reasoning `opml.export` recorded. |

## Architecture

| Layer | Module |
| --- | --- |
| Policy | `packages/feed-ingestion/src/refresh-policy.ts` — `getRefreshDemand`, `DEFAULT_REFRESH_INTERVAL_SECONDS` |
| Persist | `packages/db/src/refresh-repository.ts` — `getRefreshDemand`, `markFeedsDue`, `rescheduleOwnerFeeds`, `refreshStatus` |
| Run | `apps/server/src/refresh-job.ts` (per-feed results), `refresh-runner.ts` (one ingest adapter, three triggers) |
| Contract | `packages/api/src/refresh.ts` — input bounds and the outcome vocabulary |
| Transport | `packages/api/src/routers/ingestion.ts` — `refresh`, `refreshStatus` |
| Present | `apps/web/src/lib/refresh-status.ts`, `use-refresh.ts`, `components/refresh-button.tsx`, `new-items-banner.tsx`, `feed-refresh-button.tsx` |

## Steps

1. **Scheduling correctness first**, since everything rests on it. Drop `subscription.refresh_interval` (migration 0015); read demand from `user_preference` with a left join so a reader with no row counts as the default; add `markFeedsDue`, `rescheduleOwnerFeeds` and `refreshStatus`; call the reschedule from `preferences.update` inside its existing transaction. Covered by `refresh-repository.integration.test.ts` against real Postgres — the mock-chain unit test it replaces asserted drizzle's call shape, not behavior.
2. **Per-feed results.** `runRefreshJob` returns `results` alongside its counts; every persistence path goes through `settle`, so a rejected write reports `in_progress` rather than a verdict this run no longer owns. Extract the twice-duplicated ingest adapter into `createFeedRefreshRunner`.
3. **Procedures.** `ingestion.refresh` (mark due, then run, `protectedProcedure`) and `ingestion.refreshStatus`. Inject the runner through the tRPC context beside `feedFetchGateway`, so `packages/api` never imports from `apps/server`.
4. **Reader surface.** Pure copy and chunking logic in `src/lib/`, unit-tested; components on top. One `FeedRefreshButton` serves both `/feeds` and the guest view.
5. **End to end.** `e2e/refresh.spec.ts` stubs tRPC so chunk boundaries, coalescing, the banner, the manual-only poll and reduced motion are deterministic.
6. **Docs.** The design doc, this plan, and a README section.

## Non-goals

- Per-feed or per-category refresh intervals. One global cadence, for the reason the README already gives about layout.
- A second, global "refresh everything" control beside the scoped one.
- Cross-tab refresh coordination. The database lease already prevents a double fetch, and each tab's poll finds what arrived.
- Changing the five-minute QStash schedule, the backoff policy, or anything else PER-25 settled.
