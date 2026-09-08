# PER-49 Refresh Controls Design

This document records the design for [PER-49](https://linear.app/ikro-personal/issue/PER-49/add-manual-and-scheduled-refresh-controls). It is the reader-facing half of the ingestion work: [PER-25](https://linear.app/ikro-personal/issue/PER-25) built the fetch engine and [PER-34](https://linear.app/ikro-personal/issue/PER-34) exposed feed health. It also repairs a scheduling defect those two left behind.

## Goal

A reader decides how often Feedline checks their feeds, can check them right now, sees honest progress and an honest result, and is told about new articles without the page moving under them.

## The defect this starts from

`preferences.update` writes `user_preference.refresh_interval`, and `/feeds` has offered a 15m / 30m / 1h / manual-only select since PER-31. Scheduling reads `subscription.refresh_interval`. **Nothing has ever written that second column**, so every feed ran on its `1800` default no matter what the reader chose. Two columns shared a name and only the invisible one was consulted.

So the first change is not a feature. `getRefreshDemand(feedId)` now joins `subscription` to `user_preference`, and `subscription.refresh_interval` is dropped. The rule the ADR states — for a shared canonical feed, the shortest active automatic preference among its subscribers wins — is unchanged; the value simply comes from the row the settings page actually writes.

Dropping the column rather than propagating into it avoids a fan-out write on every preference change, and it removes the trap: with one column there is nothing to keep in sync and nothing to mistake for the other. `guestRefreshIntervalWins` in the guest transfer goes with it, since `user_preference` merging already carries the interval across sign-up.

## Layers

| Layer | Module | Responsibility |
| --- | --- | --- |
| Policy | `packages/feed-ingestion/src/refresh-policy.ts` | Pure. `getRefreshDemand(intervals)`, retry classification, backoff. Unchanged. |
| Persist | `packages/db/src/refresh-repository.ts` | Demand, leases, marking due, rescheduling, the status counts. |
| Run | `apps/server/src/refresh-job.ts`, `refresh-runner.ts` | Claims, fetches, ingests, and now reports a result per feed. |
| Shape | `packages/api/src/refresh.ts` | Pure. Input bounds, outcome vocabulary, the announced summary. |
| Transport | `packages/api/src/routers/ingestion.ts` | `refresh` and `refreshStatus`. |
| Present | `apps/web/src/lib/refresh-status.ts`, `new-items.ts`, `use-refresh.ts`, `components/refresh-button.tsx`, `components/new-items-banner.tsx` | Chunked run, progress, banner, announcements. |

## Decisions

### A manual refresh fetches; it does not queue

`ingestion.retry` marked a feed due and answered *"Feed retry queued. The feed will be checked in the background."* The fetch then happened on the next five-minute QStash tick. That is a truthful sentence about a useless control: the acceptance criteria ask for progress and an announced result, and the Technical Requirements budget an individual feed refresh at under five seconds.

`ingestion.refresh` marks the named feeds due and then runs `runRefreshJob` scoped to them, in the request. It returns what happened to each feed. The ADR's rule that manual refresh "uses the same lease and deduplication path" is what makes this safe rather than a second, parallel ingestion path — it is the same job the scheduler runs, with `feedIds` set, exactly as guest seeding has always called it.

### The browser sends four at a time

One request that refreshes nineteen feeds would run for the better part of a minute against a Render Free instance, and its progress bar could only be an animation. So the client chunks, accumulates, and re-renders after each chunk — the same shape `/feeds/import` and `/welcome` use, sharing `chunkEntries` with them. The server stays stateless between chunks: the subscription list lives in the browser.

The chunk cap is eight, matching `IMPORT_CHUNK_MAX_ENTRIES`, and the client sends four, matching `IMPORT_CHUNK_SIZE`. The reason is the same in both places: the fetch gateway refuses rather than queues when its slots are full, so a chunk larger than the gateway's own concurrency mostly produces `busy`.

### Five outcomes, because they mean different things

`updated` (with a count), `unchanged` (a 304, or a parse that inserted nothing), `in_progress`, `busy`, `failed`.

`in_progress` is the coalescing answer. The feeds were marked due immediately before the run, so the only reason one can come back unclaimed is that a lease is live — the scheduler, or another tab, is already fetching it. Reporting that is more useful than either blocking or silently pretending to have refreshed.

`busy` and `failed` are kept apart for the reason OPML import keeps them apart: "we could not check this" and "this feed is broken" are different answers, and only one of them should worry the reader. `failed` carries the sentence `failureMessage()` already produces for feed health, so the vocabulary is not forked.

The distinction has to reach the database, not just the sentence. `rate_limited` is produced only by our own gateway refusing a slot — an upstream 429 arrives as `http_status` — so a `busy` result means we never reached the publisher and learned nothing. It therefore leaves `health`, `failure_count` and the backoff ladder exactly as they were and only sets a short `retry_at`. Writing `health: "error"` there would be worse than untidy: `feed` rows are shared by every subscriber to that canonical URL, so one reader's busy moment would show everyone else a broken feed.

### Refresh is scoped to what is on screen

The control sits in the item-list header beside the layout switcher and refreshes the list's own `destination` — every feed on All Items, one category's feeds when filtered to a category, one feed when filtered to a feed. It reads state the list already holds, so there is one control instead of three and it cannot disagree with what is being shown.

A global button in the app shell was the alternative. It would refresh nineteen feeds while the reader is looking at the six in Frontend, and it would sit next to a scoped one that looks identical.

`/feeds` keeps its per-feed button, which is now the same code path with one id.

### An explicit refresh inserts; a background arrival banners

`↑ 7 new articles — Show` is pinned above the list and nothing moves until it is pressed. Scroll position, reading place, and the row under the cursor all survive.

A refresh the reader pressed is the opposite case. They are looking at the answer and they asked for it, so the items land in the list and the result is announced. A banner restating it would be a second notification for one action.

### One poll answers both questions

`refreshStatus({ destination, since })` returns `lastUpdatedAt` — the newest successful fetch in scope — and `newItemCount`, the items received since the marker. "Updated 3 minutes ago" and the banner are two readings of one cheap query rather than two polls.

It runs on the reader's chosen interval, and not at all on manual only. That is what the setting's own label promises; a hidden faster cadence would make "Every hour" untrue. `refetchIntervalInBackground` stays off, so a tab nobody is looking at costs nothing.

`since` is the moment the current list was loaded, and **the server issues it**. Arrivals are compared against `feed_item.received_at`, a server clock; a marker minted in the browser would drift against it, and a reader whose clock ran slow would be shown the same articles forever with no way to clear them. The client sends no marker on first load, stores the `asOf` that comes back, and echoes it thereafter — adopting one only from a response fetched after the reset that cleared it, since returning to the no-marker query would otherwise restore the marker it cached on arrival. Pressing Show adopts the marker the count was computed against, so an item is counted as new exactly once.

### Manual refresh overrides backoff

Marking due clears `retry_at`. A feed in a 24-hour permanent-failure backoff is precisely the feed someone presses refresh on, and "expose feed-specific recovery" is an acceptance criterion. The politeness budget is held elsewhere: a 10-second timeout, one request per origin at a time, and a global ceiling that refuses rather than queues.

Rescheduling after an interval change is the opposite case and skips those rows. Recomputing `next_fetch_at` for a feed that is backing off would defeat the backoff, and a reader choosing "every 15 minutes" is not asking to hammer a dead server four times an hour.

The same applies when our own gateway turns a fetch away: a `busy` result sets no `retry_at` on a feed with no automatic demand — one no subscriber has put on a schedule — because the reader has already been told to try again themselves.

What manual refresh does *not* do is turn "manual only" into a schedule by the back door. `retry_at` alone is enough to put a feed back in the sweep, so a manual-only reader whose feed failed would have been fetched automatically up the backoff ladder — the one thing that setting promises not to do. A failure on a feed with no automatic demand records its health and failure count but sets no `retry_at`; the reader's next press retries it.

Repeated presses are still unbounded, and deliberately out of scope here: see [PER-72](https://linear.app/ikro-personal/issue/PER-72/bound-repeated-manual-refreshes-so-they-cannot-defeat-backoff).

### Guests refresh; guests do not configure

`refresh` and `refreshStatus` are `protectedProcedure`. A guest owns the curated nineteen, the fetches coalesce through the same lease as everyone else's, and the reasoning `opml.export` recorded applies unchanged: someone evaluating Feedline who will never create an account should still see the feature work.

`refreshInterval` stays outside `isGuestWritablePreferencePatch`. It is a durable choice about background work on an identity that dies with the browser session, so guests run on the 30-minute default and the select says why rather than silently rejecting.

## Accessibility

The refresh button keeps one accessible name and marks itself `aria-busy`; renaming it to "Refreshing…" would change its accessible name mid-interaction. Progress and outcome go to the `sr-only` `role="status"` region the item list already renders.

Progress is a determinate `role="progressbar"` with a text label, so nothing is conveyed by the spinner alone — under `prefers-reduced-motion` the global reset zeroes animation duration, and a spin-only progress indicator would simply stop. Icons carry `motion-reduce:animate-none` so they hold still rather than freeze mid-turn, and the banner appears without a transition.

The banner is a `role="status"` region containing a real button, so it is announced when it appears and reachable in tab order without a focus trap. It never steals focus: the reader is mid-sentence somewhere else.

## Verification

Deterministic job tests cover changed, unchanged, timeout, permanent 404, lost lease, and the new per-feed results. Integration tests cover demand read from `user_preference`, each of the four intervals producing the right `next_fetch_at`, manual-only producing none, backoff preserved across a reschedule, coalescing to `in_progress`, and the guest rules on both procedures. `e2e/refresh.spec.ts` covers refresh all, single-feed refresh, progress, the announced result, the banner, navigation during a refresh, and reduced motion.
