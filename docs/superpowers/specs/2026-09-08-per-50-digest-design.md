# PER-50 Digest Design

This document records the design for [PER-50](https://linear.app/ikro-personal/issue/PER-50/implement-the-category-balanced-since-last-visit-digest), the "Digest / Summary View" design challenge from [`[Spec] Design Challenges`](https://linear.app/ikro-personal/document/spec-design-challenges-cae95e0bbbb4). It builds on [PER-39](https://linear.app/ikro-personal/issue/PER-39) (owner-scoped item queries), [PER-36](https://linear.app/ikro-personal/issue/PER-36) (read state) and [PER-49](https://linear.app/ikro-personal/issue/PER-49), which established that "what arrived since a marker" is counted against a server clock.

## Goal

A reader who checks in once or twice a day gets a quick, finite answer to *what did I miss?* — balanced across everything they follow, explained rather than ranked, and distinct from scrolling the main feed.

## The thing that did not exist

Every other surface in Feedline is derived from data the app already holds. This one needs a fact nobody was recording: when the reader was last here.

`user.last_active_at` exists but `touchGuest` writes it only for anonymous users. `refreshStatus`'s `since` marker is the right shape — a server-issued instant compared against `feed_item.received_at` — but it lives in React state and dies on reload. So the first change is a new table, and everything else follows from it.

## Layers

| Layer | Module | Responsibility |
| --- | --- | --- |
| Schema | `packages/db/src/schema/data-model.ts`, migration `0016` | `reader_visit` |
| Persist | `packages/db/src/visit-repository.ts` | `touchVisit`, `readVisit` |
| Persist | `packages/db/src/digest-repository.ts` | `listDigestCandidates`, `countSubscriptions` |
| Policy | `packages/api/src/digest.ts` | Pure. `resolveDigestWindow`, `selectDigestHighlights`, the constants |
| Context | `packages/api/src/context.ts` | Touches the visit on every registered request |
| Transport | `packages/api/src/routers/digest.ts` | `digest.get` |
| Present | `apps/web/src/lib/digest.ts`, `components/digest-section.tsx`, `routes/_auth/digest.tsx` | Copy, grouping, the page |

## Decisions

### A visit is a gap, not a page load

`reader_visit` holds two instants per reader: `last_active_at`, which advances while they are using Feedline, and `previous_visit_ended_at`, which is frozen for the length of a visit.

A new visit begins when a request arrives at least four hours after the reader's last activity. At that moment the old `last_active_at` becomes `previous_visit_ended_at`, and the digest window opens there. Reloads, second tabs and navigation between destinations all extend the visit they are already in.

The alternative — every dashboard load advances the marker — makes the digest empty out the moment the reader presses refresh, and would need a "too soon" special case anyway. Making the gap the rule means there is no special case to forget.

Two columns carry the whole thing because the window measures from the **end** of the previous visit, not its start. If you browsed 09:00–09:30 and came back at 18:00, the articles that arrived at 09:15 were on screen while you were reading; listing them under "what you missed" would not be true.

### The visit is written from the request context, not from the digest

`createContext` calls `touchVisit` for every registered reader, beside the `touchGuest` call that has always been there. A visit is time spent in Feedline, not time spent on `/digest`; if only the digest advanced the marker, a reader who used the app all week and opened the digest twice would be told they had been away for days.

It is one statement — an upsert whose `setWhere` is a five-minute throttle, exactly the throttle `touchGuest` uses. The gap is longer than the throttle, so a rollover always passes it, and the read in `digest.get` sees the marker the same request produced.

Kept out of `user_preference` deliberately: `preferences.update` takes that row `for update` and guards it with `revision`, and a per-request activity write has no business contending with an optimistic-concurrency protocol.

### The window has a floor and a ceiling

A first-ever visit has nothing behind it, so it covers the last 24 hours. A gap longer than seven days is clamped to seven, because a fortnight of catching up is not catching up and the selection would become a sample of ancient news.

Each of the four cases carries its own `reason` — `previous-visit`, `first-visit`, `capped`, `guest` — and every sentence on the page is derived from it. The copy cannot drift from the rule that produced the list.

### Arrival, not publication

Membership is `feed_item.received_at > windowStart`. What you missed is what reached your reader while you were away, not what somebody wrote. A feed that back-dates its articles, or one Feedline only started polling yesterday, is answered correctly by that rule and would flood or vanish under the other.

It also settles the missing-dates case for free, since `received_at` is `not null`. Ordering still uses `coalesce(published_at, received_at)`, the same `itemInstant` expression `feed_repository` files items by, so an undated article sorts by when it arrived rather than dropping out of the ordering.

The page says "arrived", not "published", because that is what it means.

### Hundreds of new items are bounded in SQL

Selection never takes more than two articles from one source, so the candidate query only ever needs two rows per feed. A `row_number()` partitioned by `subscription.feed_id`, filtered to `<= 2`, holds the result at `2 × feeds` — 38 rows for the curated nineteen — however many hundreds arrived overnight.

A second query, run in parallel the way `listItems` runs its count, groups `count(*)` by category. Those totals decide which sections exist, in what order, and what each one's "6 of 31" says, so a section can never claim a number its own query did not produce.

### One loop is the whole balancing rule

`selectDigestHighlights` builds each category's queue by round-robin across its sources — newest first, at most two each — then hands out the twenty-four slots one at a time, categories in order, skipping any that has run out.

That single loop produces "an equal share, redistributed" without any quota arithmetic: with capacities of 31, 2, 9, 58 and 4 it settles on 6 / 2 / 6 / 6 / 4. A quiet category takes what it can and leaves the rest; a busy one cannot take more than the cap allows.

Proportional shares were the alternative and are what "category-balanced" exists to prevent: the category that published fifty-eight times would be most of the digest, which is the main feed with extra steps.

Selection is round-robin; presentation inside a section is newest first. A section is two to six rows, the rows name their own source, and a reader scanning "what did I miss in Frontend" expects recency.

### Nothing is ranked, and the page says how it chose

"Why these 24?" is a `<details>` under the totals that states the rule in one paragraph. The acceptance criterion asks the digest to explain why content appears; a disclosure answers it for the reader who wonders without taxing the one who does not.

The totals are exact rather than clamped at `99+`. The 99+ rule exists for notification badges, where a precise count is anxiety with no purpose. Here the number is the explanation for why the digest is twenty-four articles and not a hundred and forty-two.

### The digest is a snapshot of the visit

`digest.get` is fetched with `staleTime: Infinity` and no focus refetch, and nothing invalidates it. The window's end is `now`; refetching would move it forward and reshuffle the page under someone halfway down it.

Read and saved state still change on the page — both mutations patch the cached digest through `setDigestItemState` — but the selection itself holds still for as long as the reader is looking at it.

### There is no "mark the digest read"

The digest is a selection, not a scope. Marking "the digest" read would mark twenty-four of a hundred and forty-two articles and leave the reader believing they were done.

The acceptance criterion says digest completion must not silently mark everything read; the honest reading of that is not to offer the button at all. Each section's "See all" link lands on the category, where `markAllAsRead` already exists and marks a scope that means something.

Opening an article behaves exactly as it does anywhere else, because the rows are ordinary `FeedItemRow`s. Reading on from one stays inside the category it came from, so next and previous walk the same list "See all" opens.

Uncategorized is the exception, and it is the reading list's gap rather than the digest's. `itemPageInputSchema` takes a feed or a category, and there is no way to say "category is null" — the sidebar's Uncategorized is a disclosure, not a destination. Rather than have that section's link say "See all" and quietly land on All Items, it says "Browse all items", which is where it goes. Its rows fall back to the same scope: All Items is the narrowest list that contains every uncategorized article. Giving the whole stack a real uncategorized destination changes the cursor's destination fingerprint, `buildItemScopePredicate`, and the scope of `markAllAsRead` and `refreshStatus` — [PER-39](https://linear.app/ikro-personal/issue/PER-39)'s contract, not this issue's, so it is tracked as [PER-73](https://linear.app/ikro-personal/issue/PER-73/give-uncategorized-feeds-a-real-reading-destination).

### Guests read the digest; guests are not remembered

`digest.get` is a `protectedProcedure`, for the reason `opml.export` and `ingestion.refresh` already recorded: someone evaluating Feedline who will never create an account should still see the feature work.

What a guest does not get is a marker. `createContext` writes `reader_visit` only for registered readers, so a guest's window is computed fresh on every request and nothing about their reading outlives the browser session — the acceptance criterion's "current session history only", enforced by there being nothing else to draw on. The window is the same 24-hour floor a first visit uses, and the page says so and says what an account adds.

Because guests never have a row, `guest-account-transfer` needs no new step.

### Timezones cannot break a window made of instants

The window is two timestamps, not a calendar day, so there is no midnight to be on the wrong side of. The reader's local rendering is `formatFeedDate`, the same `Intl` formatting every other timestamp in the app uses, with the full date in `sr-only` text and `title`.

`user_preference.timezone` is not consulted, and does not need to be. A day-based digest would have needed it, which is one more reason this one is not day-based.

## Accessibility

Each category is a `<section aria-labelledby>` with an `<h2>` and a real `<ul>`, so the page outlines as a digest of categories rather than one long list. The window is a `<time dateTime>` carrying the relative form visibly and the full form for assistive technology.

The loading skeleton is `aria-hidden`: the `sr-only role="status"` region already says the digest is loading, and empty placeholder rows read as nothing useful. Action outcomes go to a second `role="status"` region, the pattern every other list surface uses.

The "See all" links carry their destination in `sr-only` text — "See all 31 in Frontend" — so a link list is not thirty repetitions of "See all".

## Verification

- `packages/api/src/digest.test.ts` — the four window cases including a non-UTC clock, the 6/2/6/6/4 redistribution, the per-source cap, single-source and single-category sections, fewer articles than slots, none at all, and an undated article filed by arrival.
- `packages/db/src/visit-repository.integration.test.ts` — first visit, a touch inside the throttle writing nothing, a long session staying one visit, the rollover, the marker holding still afterwards, owner isolation.
- `packages/db/src/digest-repository.integration.test.ts` — window membership by `received_at`, back-dated arrivals, the two-per-feed cap in SQL, undated ranking, per-category totals and ordering, read/saved state, custom titles, owner isolation.
- `packages/api/src/routers/digest-router.test.ts` — the stored marker, the guest window with no marker read or written, section ordering, the totals a section reports, and when `countSubscriptions` is asked.
- `apps/web/src/lib/digest.test.ts` — one sentence per reason, exact totals, singulars, the three empty states.
- `e2e/digest.spec.ts` — the explanation, the grouping, the links out, opening one article and marking only it, the absence of a bulk control, first-visit and guest copy, both empty states, and the sidebar destination.
