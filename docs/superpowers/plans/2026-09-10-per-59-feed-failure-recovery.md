# PER-59 — Integrate feed errors, failure isolation, health summaries, and recovery

Linear: https://linear.app/ikro-personal/issue/PER-59/integrate-feed-errors-failure-isolation-health-summaries-and-recovery
Branch: `iankakaruzia/per-59-integrate-feed-errors-failure-isolation-health-summaries-and` (git worktree)
Design: [`2026-09-10-per-59-feed-failure-recovery-design.md`](../specs/2026-09-10-per-59-feed-failure-recovery-design.md)

## Context

PER-25 built the fetch engine, PER-34 put health on `/feeds`, and PER-49 added refresh. This change makes them add up. Failures read in plain language and say what happens next, and a slow or broken feed no longer holds back healthy ones. An offline browser is recognised as offline rather than blamed on feeds, and health shows where the reader is: the sidebar, the failing feed's own list, and announcements.

### Decisions taken

| Decision | Choice |
| --- | --- |
| Failure copy | **One `describeFeedFailure`** in `feed-ingestion`, used by server and web. `next` is built from `retry_at` |
| Attribution | Failure lookup **skips `rate_limited`** and carries `http_status` |
| Refresh transport | **Pool of four single-feed requests**, unbatched via `splitLink`, 45s client timeout |
| Client failures | A client-only **`not_checked`** outcome: offline, unreachable, timed out |
| Aggregate | **Sidebar line + `/feeds` summary**, zero-filled, temporary and permanent split |
| Announcements | **Transitions only**, coalesced, silent on first load and for acknowledged feeds, never for stale |
| Failing feed's list | **Inline notice with Refresh**. Gentler note for stale feeds |
| Sidebar markers | **Error only** |

## Steps

1. **Vocabulary.** `packages/feed-ingestion/src/failure-copy.ts` with a test for every code and status. Delete `failureMessage` from `packages/db/src/feed-health.ts`.
2. **Data.**
   - `listSubscriptions` skips busy attempts and exposes `httpStatus`, `nextRetryAt` and `lastCheckedAt`.
   - `healthSummary` returns zero-filled `counts`, `failing` and `feeds`.
   - `finishFailure` results carry `httpStatus` and `retryAt`.
   - Integration tests cover retention through failure, recovery, repeated 404s and mixed outcomes.
3. **Refresh.**
   - `splitLink` for `ingestion.refresh`.
   - Quieter `QueryCache.onError`.
   - `lib/refresh-pool.ts`, and the runner rebuilt on it with `not_checked` and offline stop.
   - `useOnlineStatus`, and refresh buttons disabled offline.
4. **Health surfaces.**
   - `FeedHealthProvider` with its poll, acknowledgement and announcer.
   - `describeHealthTransitions`.
   - The sidebar summary line and error markers.
   - The shared `FeedHealthSummary` and `FeedHealthBadge`.
   - `FeedHealthNotice` in the feed destination.
   - `OfflineNotice`.
5. **End to end.** `e2e/feed-health.spec.ts`, plus existing fixtures moved to the new summary shape.
6. **Docs.** The design, this plan, and a README section.

## Non-goals

- Reclassifying storage errors that are currently recorded as `malformed_feed`. That is [PER-74](https://linear.app/ikro-personal/issue/PER-74/stop-recording-storage-failures-during-refresh-as-malformed-feeds).
- A dedicated health dashboard route. The `/feeds` summary and the sidebar line cover the requirement.
- Changing classification, backoff, gateway limits or the QStash schedule.
- Bounding repeated manual refreshes, which is PER-72.
