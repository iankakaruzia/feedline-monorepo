# PER-59 Feed Failure and Recovery Design

This document records the design for [PER-59](https://linear.app/ikro-personal/issue/PER-59/integrate-feed-errors-failure-isolation-health-summaries-and-recovery). It connects three earlier pieces of work. [PER-25](https://linear.app/ikro-personal/issue/PER-25) built the fetch engine and its typed failures. [PER-34](https://linear.app/ikro-personal/issue/PER-34) put a health badge on `/feeds`. [PER-49](https://linear.app/ikro-personal/issue/PER-49) gave the reader a refresh button. Each works on its own, but together they do not yet tell a reader what went wrong, whether it will fix itself, or what they can still read.

## Goal

When a feed fails, the reader learns what happened in plain words, whether it is likely to pass, what they can still read, and what Feedline will do next. None of it costs them the feeds that are working.

## What was wrong

**The copy was wrong in the one case that mattered.** Every temporary failure ended with "Automatic retry is scheduled." A reader on manual-only gets no automatic retry: PER-49 made `finishFailure` set no `retry_at` for a feed nobody has put on a schedule. So the sentence was false for exactly the readers who have to act on it.

**Six permanent causes shared one sentence.** `not_found`, `blocked_address`, `invalid_url`, `redirect_policy`, `redirect_limit` and `response_too_large` all became "Permanent policy failure." "Policy" is our word, not the reader's. An upstream 429 or 403 arrives as `http_status` and became "Temporary feed failure," which names nothing.

**There were two vocabularies.** `failureMessage` in `packages/db` and `feedFailureReason` in `apps/web` disagreed, and only one of them was used.

**The reason could name the wrong failure.** `listSubscriptions` read the latest non-success attempt. That includes `rate_limited` rows, which is our own gateway refusing a slot, and PER-49 made those leave `health` untouched. A feed that timed out and was then turned away by a busy gateway kept `health: error` but showed "busy" as the reason.

**The browser blamed feeds for its own connection.** When a refresh request failed in transit, every feed in the chunk was recorded as `failed/network`. The per-feed button then said "Temporary network failure" about a publisher that nobody had asked.

**One slow feed delayed the rest.** The runner sent chunks of four in sequence over a non-streaming `httpBatchLink`, so a feed taking the full ten-second deadline held back every chunk behind it.

**Nothing noticed the reader was offline.** There was no online detection, and the global `QueryCache.onError` raised a toast for every failed background poll.

**Health lived on one page.** A failing feed's own article list said nothing about it. The sidebar had no marker, and recoveries went unannounced.

## Decisions

### One vocabulary, owned by the package that owns the codes

`describeFeedFailure` lives in `packages/feed-ingestion/src/failure-copy.ts`, next to `FetchFailureCode`, and both server and web import it. It takes the category, the HTTP status, the permanence flag and the next retry time. It returns four things:

- `kind`: temporary or permanent
- `label`: a short name, such as "Timed out" or "Not found (404)"
- `detail`: one plain sentence saying what happened
- `next`: what Feedline will do about it

`http_status` is split by status. A 429 is the publisher asking us to slow down, a 401 or 403 is the publisher refusing access, and anything else names its number.

A feed can be in error with no failing attempt left to name. The function still answers in that case, with "Couldn't refresh."

`failureMessage` is deleted rather than kept in sync.

### `next` says only what is true

The sentence is built from `feed.retry_at`, now exposed as `nextRetryAt`:

| Situation | Sentence |
| --- | --- |
| Temporary failure, retry in the future | "Feedline will try again in 20 minutes." |
| Retry time already passed | "Feedline will try again shortly." |
| Permanent failure, still scheduled | The daily check, and what the reader can do about it |
| No automatic demand | "Automatic checks are off for this feed. Refresh to try again." |

### Blame the attempt that set the state

The latest-failure lookup skips `rate_limited` attempts and carries that attempt's `http_status`. The row that explains `health: error` is now the row that caused it.

### "Not checked" is not "failed"

The client runner gets a fourth kind of answer, `not_checked`, with a reason: `offline`, `unreachable` or `timed_out`. It is the browser's verdict on its own request and never reaches the server. Its sentences are about Feedline, never about the feed: "3 weren't checked because Feedline didn't answer."

The server has a matching rule of its own. When the refresh job's own bookkeeping throws — a database write, not the publisher — the feed comes back `busy`: nothing was learned and nothing was saved, so it is the same answer as the gateway turning us away. Failures are also not recorded once another run holds the feed's lease, as was already the case for successes.

### A pool, not a queue of chunks

The runner keeps four single-feed requests in flight and starts the next as soon as one returns. A slow feed now occupies one slot for its ten seconds while the other three keep moving. Four still matches the gateway's global concurrency, for the reason PER-49 gave: the gateway refuses rather than queues.

A pool over a batching link is still a queue, because concurrent calls in the same tick would share one response. `ingestion.refresh` therefore goes through `splitLink` to an unbatched `httpLink`.

Each request carries a 45-second client timeout. The server's fetch deadline is ten seconds, and the rest leaves room for a Render Free cold start. When a request times out, the feed is marked `not_checked/timed_out`.

Articles land as their feeds finish. A coalescing invalidator refetches items and navigation as `updated` results arrive, with at most one refetch in flight, so a healthy feed's articles do not wait for a broken neighbour.

### Offline stops the run instead of failing it

The runner checks `onlineManager` before each dispatch. Going offline mid-run stops dispatching, and the remaining feeds become `not_checked/offline`. While offline the refresh buttons are `aria-disabled` rather than `disabled`: they stay focusable, so the reason linked through `aria-describedby` can actually be reached, and their accessible names stay stable. Pressing one does nothing.

An offline notice in the app shell says what still works. When the connection returns it says "Back online" once, then hides.

The global error toast stays quiet for background refetches, which keep showing their cached data and have inline state of their own, and for anything that fails while offline.

### The app shell watches health

`FeedHealthProvider` polls `ingestion.health` at the reader's chosen interval. It does not poll on manual-only, or while the tab is hidden, which is the promise PER-49 made about cadence. The summary now reports:

- zero-filled counts of `active`, `stale` and `error`
- how many errors are temporary and how many are permanent
- each feed's health, permanence and last check. A feed can fail again for a new reason, with a new retry time, without ever leaving `error`, so the last check is what tells the browser its badge may be out of date

The attempt arrays it used to return are dropped. Nothing read them, and the attempts are still recorded in `feed_fetch_attempt` and in the logs.

When a feed's state changes between polls, the provider invalidates `subscriptions` and `navigation`, so badges update in place and nothing moves under the reader.

### Announce transitions, not states

One polite sentence per poll, and only when something changed:

- Silent on first load, and for feeds that were added or removed.
- Silent for the feeds the reader just refreshed. Their own refresh already announced the result, so the runner acknowledges those feeds to the provider.
- Stale changes are never announced. Going quiet is slow and needs no action.
- One or two feeds are named: "Smashing Magazine recovered."
- Three or more are counted: "3 feeds couldn't be refreshed."
- Recoveries and failures share one sentence.

### Where health shows

- **Sidebar.** One line under the Feeds heading: "19 feeds healthy", or "2 feeds need attention" linking to `/feeds#feed-health`. Rows of erroring feeds get an icon and a visually hidden "(couldn't be refreshed)". Stale feeds get no marker, because a feed that publishes rarely is not broken; A List Apart is in the sample data to prove it.
- **`/feeds`.** Registered and guest views share one summary: an icon, count and label for each state, and errors split into temporary and permanent. The registered view gains the loading and error states the guest view already had. Each row's badge adds a Temporary or Permanent chip and the three sentences from `describeFeedFailure`, and always shows the last successful fetch.
- **A failing feed's own list.** A notice above the retained articles. For an error it says what happened, when the articles on screen were last fetched, what happens next, and offers "Try again". For a stale feed it is gentler: no new articles since a date, perhaps because the feed publishes rarely, with "Check now". The list header already has "Refresh {feed}", so the notice's button is named for what it offers there instead of repeating one name for one action. Its accessible name leads with those same words, "Try again Feed 1", so a voice-control user can say what they see. The notice is not a live region, since transitions are the provider's to announce. Category and All Items views show nothing extra; the sidebar markers cover them.

### Adding a feed is a successful fetch

The retention tests turned up a gap. Only the refresh job wrote `last_successful_fetch_at`, although subscribing, OPML import and the refresh ingest all fetch and parse a feed before `upsertFeed` stores it. So a feed that failed on its first scheduled check showed its articles under "No successful fetch yet". Adding and importing now pass `fetchedAt` to `upsertFeed`, which records the fetch as a success and clears any failure it disproves. Otherwise a shared feed still in error would show a new reader a broken feed that had just answered. The refresh job leaves `fetchedAt` unset, because its lease-guarded completion owns what a refresh learned.

## What stays the same

Failures still never delete items or clear `last_successful_fetch_at`. That was already true, and this change adds integration tests that prove it across failure, recovery and repeated permanent failure. Classification, the backoff ladder, the per-origin limit, and PER-49's refresh-overrides-backoff rule are unchanged.

## Out of scope

An error while storing a parsed feed is still recorded as `malformed_feed`: one try block in `refresh-job.ts` covers parsing, finding the owner and ingesting. Fixing it means deciding whether our own storage failure should mark a shared feed as broken. PER-49 answered that question for the busy gateway, and it deserves the same care here, in [PER-74](https://linear.app/ikro-personal/issue/PER-74/stop-recording-storage-failures-during-refresh-as-malformed-feeds).

## Accessibility

- Health is always an icon plus text, never colour alone. Colours come from the Brand Kit's `--success`, `--warning` and `--error` tokens rather than raw Tailwind palette values.
- Transitions use one polite status region. Offline and back-online use the notice's own status role. Refresh results keep the list's existing region.
- The refresh buttons keep one accessible name when disabled offline. The explanation is linked, not substituted.
- Nothing takes focus or moves. Badges update in place, and the notice renders only once the subscription row is available.

## Verification

- **Unit:** the failure vocabulary for every code and status, next-retry phrasing, the pool's concurrency and early stop, transition sentences, and the summary sentences with `not_checked`.
- **Integration:** items and last success are retained through a 503, recovery on a 200, repeated 404s staying permanent, and a timeout and a success in the same refresh. Also that a busy attempt no longer masks the real failure, and the zero-filled summary.
- **End to end** (`e2e/feed-health.spec.ts`): a mixed healthy and failing library, the failing feed's notice with retry and an announced recovery, a slow feed that does not hold back the others, a background recovery announced once with no toast, repeated permanent failure, and an offline client.
