# PER-73 Uncategorized Destination Design

This document records the design for [PER-73](https://linear.app/ikro-personal/issue/PER-73/give-uncategorized-feeds-a-real-reading-destination). It finishes a sentence [PER-39](https://linear.app/ikro-personal/issue/PER-39) left unsaid and [PER-50](https://linear.app/ikro-personal/issue/PER-50) had to work around.

## Goal

A reader can browse the feeds they have not filed into a category, the way they can browse any category.

## What was missing

PER-39 gave the item query a destination: a feed, or a category, or neither. "Neither" means the whole library, so there was no way to say "the ones with no category" — `buildItemScopePredicate` simply dropped its second conjunct and answered with everything.

The sidebar reflected that. Categories were links; Uncategorized was a `<details open>` disclosure, because a `<summary>` cannot be a link and there was nowhere for it to lead. It had counts and no destination, which is a heading that describes rows the reader cannot reach.

PER-50 hit the wall from the other side. Its digest groups by category, and the uncategorized section's link had to say "Browse all items" rather than a "See all" it could not honour; its rows fell back to All Items for next and previous. That was honest and it was a gap.

## Decisions

### A third destination, not a fourth copy of the rule

`itemPageInputSchema` gains `uncategorized: z.literal(true).optional()`, and the exclusivity rule becomes "at most one of three".

That rule was written out four times — in `itemDestinationSchema`, `itemPageInputSchema`, `itemNavigationInputSchema` and `refreshStatusInputSchema`. Widening a copy-pasted refinement in four places is how the item list ends up accepting a destination that `refreshStatus` rejects, so the fields and the predicate are now one exported shape the four schemas share.

The flag is `true` or absent, never `false`. A false one would be a second spelling of All Items, and the cursor's destination fingerprint compares the two: two ways to say the same thing is how a cursor stops matching itself.

The alternative was a discriminated `scope` union, which makes the illegal combinations unrepresentable rather than refuted. It is the better shape and it rewrites every call site in `db`, `api` and `web` — a change worth making on its own, not as freight on this one.

### Uncategorized means "not in a live category"

Not `category_id is null`. `buildNavigationSnapshot` has always filed a feed under Uncategorized when its category is null **or** missing, and a category being deleted keeps its row for the length of its ten-minute undo window while disappearing from the sidebar immediately.

So during that window the sidebar counts those feeds under Uncategorized. Had the destination read only nulls, the heading would have claimed a number its own list could not produce. The predicate is `category_id is null or not exists (a live category with that id)`, which is the same sentence `buildNavigationSnapshot` says in JavaScript.

The `not exists` hits the `category` primary key, and the owner conjunct still leads the predicate.

### One predicate, because two would drift

`buildItemScopePredicate` moved out of `feed_repository` into `item-scope.ts`. `refresh_repository` had its own inline copy of the same ternary, so "the item list and the refresh control describe the same feeds" was true by coincidence rather than by construction. Adding a third branch to one of two copies is the bug that copy was waiting for.

Item listing, search, item navigation, mark-all-as-read and refresh status now all mean the destination the same way.

### The cursor carries it

`itemPageCursorSchema` gains `uncategorized`, defaulting to `false` so cursors minted before this change still decode — the trick `feedId` and `categoryId` already use. `cursorMatchesDestination` compares all three.

This matters most where it looks least necessary: for a reader who has filed nothing, All Items and Uncategorized hold exactly the same rows, so a cursor crossing between them would appear to work until the day they created a category.

Search has its own cursor with its own scope hash, and `uncategorized` joins the fingerprint for the same reason.

### The sidebar entry becomes what a category already is

The disclosure is gone. Uncategorized is now the same `<Link>` plus feed list a category row is, with the same chevron, the same counts, and the same active styling. It could not be a link and a disclosure at once, and matching the rows above it is worth more than a collapse toggle no category has either.

Both it and the category links gained `activeProps={{ "aria-current": "page" }}`. They styled themselves active without ever saying so, which the Library links above them had right all along. Default `activeOptions` is an inclusive search-param match, which is what a scoped link wants; `exact: true` stays reserved for All Items, whose empty `search` would otherwise match every destination.

### The empty state is not an apology

"Nothing is waiting to be filed." The other filtered empty states explain something the reader is missing; this one describes a finished job. It is also the state a reader who follows nothing at all sees, so it says where unfiled feeds will appear rather than claiming everything is filed.

### The digest stops apologising too

`digest-section.tsx` loses its special case. The uncategorized section's link says "See all 3 in Uncategorized" like every other section, and its rows carry the uncategorized destination, so reading on walks the list the link opens. "Browse all items" now appears only in the digest's own empty state, where it is the honest answer.

### Search and the palette follow the sidebar

Cmd/K lists Uncategorized in its Categories group whenever it holds feeds, because the palette mirrors the sidebar and the sidebar now has it. `/search`'s category filter gains the same option; its radio group needs a name in the same space as the category ids, and a word cannot collide with a UUID.

## Verification

- `packages/db/src/item-pagination.test.ts` — each pair of destinations rejected, `uncategorized: false` rejected, the flag round-tripping through a cursor, and a pre-existing cursor still decoding.
- `packages/db/src/feed-repository.integration.test.ts` — the page and its exact counts, a feed whose category is pending delete read as uncategorized, a filed feed excluded, owner isolation, a cursor refused in both directions between All Items and Uncategorized, and mark-all-as-read scoped with undo.
- `packages/db/src/refresh-repository.integration.test.ts` — `refreshStatus` narrowing its feeds and its arrivals.
- `packages/db/src/item-search.test.ts` — the fingerprint separating uncategorized from unscoped.
- `packages/api/src/routers/ingestion-router.test.ts` — the destination passed through, and refused beside another.
- `apps/web/src/lib/feed-items.test.ts`, `command-actions.test.ts`, `search.test.ts` — the scope copy, the palette entry appearing only when it has feeds, the filter chip.
- `e2e/feed-list.spec.ts` — the sidebar link, its URL, its active state, its empty state, and its distinctness from All Items.
- `e2e/digest.spec.ts` — the section's "See all" landing on the destination.
