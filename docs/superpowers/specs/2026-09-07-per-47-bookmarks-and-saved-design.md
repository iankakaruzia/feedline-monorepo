# PER-47 Persistent Bookmarks And The Saved Section Design

**Status:** Approved by the product owner on 2026-09-07

## Outcome

Readers build a durable read-later list. They save and unsave from the feed list, from
search results, and from the reader; Saved is a top-level destination carrying its
count; the list sorts by date saved or date published and can be searched; removal is
immediate, reversible, and announced; and saved state survives a feed refresh.

## Source Requirements

- Linear issue: [PER-47](https://linear.app/ikro-personal/issue/PER-47/implement-persistent-bookmarks-and-the-saved-section)
- Core requirements, Bookmarks / Save for Later: [Linear document](https://linear.app/ikro-personal/document/spec-core-requirements-e37981c15449)
- UI/UX patterns: [Linear document](https://linear.app/ikro-personal/document/guidance-uiux-patterns-de5d1e0ae0f8)
- Accessibility: [Linear document](https://linear.app/ikro-personal/document/guidance-accessibility-c11dc48dff34)
- Persistence, authentication, and guest sessions: [Linear document](https://linear.app/ikro-personal/document/adr-persistence-authentication-and-guest-sessions-a52616a351ef)

## Starting point

PER-24 anticipated this feature and left almost all of the storage in place. The
`bookmark` table has existed since migration `0001` with the exact keyset index a
saved list wants — `bookmark_owner_created_idx (owner_id, created_at DESC, item_id
DESC)` — and `migrations.integration.test.ts` already asserts both. The guest account
transfer already moves bookmark rows under `onLinkAccount`, and guest purge cascades
them. Nothing in `packages/api` or `apps/web` read or wrote the table.

**This design therefore ships no migration.** It fills in the repository, the
procedures, and the surfaces.

## Ownership, and the one asymmetry worth stating

Every query derives the owner from the verified session; a client-supplied owner is
never accepted. Within that:

- **Saving requires a live subscription.** `setBookmark` runs the same
  `subscription ⋈ feed_item` ownership probe `setItemReadState` runs, so a reader can
  only save what their own feeds delivered.
- **Reading and removing require only the bookmark row.** The feed removal dialog
  already promises that "articles, read state, and bookmarks stay available" after
  unsubscribing, and the PER-24 retention rule is that a bookmark blocks pruning. A
  bookmark row is itself proof of ownership.

Consequently `listSaved` starts `.from(bookmark)` and joins `subscription` only as a
left outer join, so a custom source title still wins where one exists and the
canonical feed title takes over where it does not. `feedRepository.getItem` widened
the same way — it previously inner-joined `subscription`, which would have made a
saved article from an unsubscribed feed a 404 from its own saved list.
`getItemNavigation` stays subscription-scoped, so such an article simply has no
previous or next, which is honest.

Guests need no special handling anywhere. They are Better Auth anonymous `user` rows,
so `protectedProcedure` and `ctx.ownerId` cover both audiences, the transfer service
carries their list over if they sign up, and the 24-hour purge takes it if they do
not. "Guest bookmarks last for the session" is a property of the existing lifecycle,
not new code.

## Query contract

```ts
type SavedItemsInput = {
  cursor?: string | null;
  query?: string;                    // up to 256 characters
  sort?: "saved" | "published";      // defaults to "saved"
  limit?: number;                    // defaults to 25, max 100
};

type SavedItemsPage = {
  items: Array<{
    id, feedId, title, titleHighlight, summaryHighlight, itemUrl,
    publishedAt, receivedAt, savedAt, sourceTitle, iconUrl,
    hasContent, isRead, isBookmarked,
  }>;
  nextCursor: string | null;
  savedCount: number;   // everything the reader has saved
  matchCount: number;   // what the current search matches
};
```

`titleHighlight` and `summaryHighlight` are always present. With a search term they
carry `ts_headline` output; without one they carry the same SQL-normalized plain text.
One shape means the row component has one path.

### Ordering and pagination

| Sort | Order |
| --- | --- |
| `saved` (default) | `bookmark.created_at DESC, bookmark.item_id DESC` |
| `published` | `coalesce(published_at, received_at) DESC, feed_item.id DESC` |

Both are **strict keyset**, not offset. Unlike `/search`, ordering here is by date and
never by relevance rank, so there is no reason to inherit search's 500-row window.
Timestamps are truncated to milliseconds so the comparison matches what the cursor
round-tripped through JSON.

The cursor carries both instants plus a fingerprint of the normalized `{sort, query}`.
A cursor taken under one sort or search term replayed against another is a
plain-language `BAD_REQUEST` rather than a silently wrong page — the same guarantee
`cursorMatchesDestination` gives the item list and `fingerprintSearchScope` gives
search.

### Searching within saved items

The filter reuses the `feedline_search` configuration and the `search_vector` GIN
index PER-52 installed, so `cafe` finds `café` and `index` finds `indexing`, exactly
as on the search page. Highlighting reuses the same `STX`/`ETX` sentinels, stripped
from the source first so feed content cannot forge a highlight, and rendered as
`<mark>` elements rather than markup.

The chosen date sort is preserved: relevance ranking is not offered here, because a
read-later list is something a reader is walking through in order, not ranking. A
query that reduces to no lexemes returns the empty shape without a database round trip
while still reporting a truthful `savedCount`.

The SQL builders those two surfaces now share moved out of `feed-repository.ts` into
`item-search-sql.ts`; the alternative was a second copy of `ts_headline` handling.

## Surfaces

`ingestion.savedItems` and `ingestion.setBookmark` sit beside the read-state
procedures, both `protectedProcedure`. The repository throws plain `Error`s and the
router translates them, matching the established convention.

`bookmark-repository.ts` is its own module rather than more of `feed-repository.ts`,
which is already 1383 lines.

**Reversibility.** On the feed list, in search results, and in the reader, the toggle
is its own undo: state changes in place, the control announces itself through
`aria-pressed`, and a live region says what happened. No toast — the UI/UX guidance is
explicit that routine actions do not get ceremony. On the saved list the row
disappears, so that is the one surface with an undo: the removal returns the instant
the row was saved under, and undo passes it back so the row returns to the place the
reader last saw it rather than to the top. This is the split the mark-all-as-read flow
already uses — toast carries the affordance, the live region carries the announcement.

**Naming the save control.** Every save control names the article it acts on, so
the split pane does not offer a row of "Save <article>" buttons beside one bare
"Save". The wording differs by whether the control shows a word of its own: an
icon-only row button takes the clearer "Remove <article> from saved", while the
reader's labelled button must open its name with the word it displays, or speech
input cannot reach it by what it says (WCAG 2.5.3 Label in Name). There the name is
"Saved <article>" and `aria-pressed` carries the direction.

**Idempotence.** The insert is `onConflictDoNothing` and the delete is unconditional,
and the optimistic cache write is a set rather than a toggle. A double click therefore
cannot produce two rows or leave the UI disagreeing with the server.

**One mutation, four caches.** The same article can be on screen in the item list,
search results, the saved list, and the reader at once, so `useBookmarkMutation`
applies its optimistic write to all four, snapshots each, and restores every snapshot
on failure. The reader needed its own transform because it holds one article rather
than a page of them — without it, saving from the reader left the button showing the
old state.

**Saved count.** `navigationRepository.getSnapshot` gained `saved: { count }` as a
third parallel query, so the sidebar stays on one request and the count is refreshed
by the invalidation the mutation already performs. It caps at "99+" through the
existing `CountLabel`, which also announces the exact number.

**Row consolidation.** Giving `FeedItemRow` optional highlight props made
`search-result-row.tsx` redundant — it was `StandardRow` plus highlighting, down to
the identical intrinsic size — so it was deleted and `/search` renders the shared row.
Search results gained the save control as a side effect of sharing one row.

**`/saved`** is a sibling of `/search` under `_auth`, so it inherits the shell without
entering the dashboard's split-pane layout. All of its state is validated search
params, so a saved search is shareable and history behaves. Its search field carries
`data-search-input`, which makes the existing `/` hotkey focus it while on the page at
no extra cost. The list honours the standard/compact layout preference, so a reader
gets one reading density across the app.

**`s`** toggles the article that is open. The listener lives on the article route,
which renders in both the full-page reader and the split pane, so one registration
covers the chosen scope. The predicate is pure and refuses modifiers, IME composition,
and editable targets, so `s` stays an ordinary letter in any text field. List
selection with `j`/`k` belongs to PER-48.

**Guest conversion.** A guest's first save records a `bookmark-saved` milestone.
Keeping something to read later is the moment an account starts to matter; the prompt
still appears at most once per session and stays dismissible.

## Performance

Measured against the `db:fixtures` dataset — 10,000 items, 500 bookmarks for one
owner — with `EXPLAIN (ANALYZE, BUFFERS)`:

| Query | Execution |
| --- | --- |
| First page, date saved | 7.4 ms |
| First page, date published | 5.1 ms |
| Search within saved | 0.26 ms |

The search filter uses `feed_item_search_vector_idx` as intended. Neither sort uses
`bookmark_owner_created_idx` at this size: the planner correctly prefers to scan 500
bookmark rows and top-N heapsort them, and the index is there for when a reader's list
justifies it. No new index is warranted, and any that later proves necessary must ship
through `concurrent-indexes.ts` rather than a migration.

## Testing

- **Unit (db):** cursor round-trip, fingerprint mismatch across sort and query, input
  validation, and clamping a restored save time.
- **Integration (db), 28 cases:** owner and guest isolation; idempotent repeat saves
  and removals; undo restoring position; both sorts including tied save times;
  keyset paging with no duplicates or gaps; a cursor refused across sorts; case,
  diacritic and stem folding; sentinel forgery; `savedCount` versus `matchCount`;
  custom versus canonical source titles; a bookmark on an unsubscribed feed still
  listed, still readable, and still removable; an unsaved article from a dropped feed
  still unreachable; and `isBookmarked` on the list and on search results.
- **Unit (api):** argument pass-through, invalid cursor mapped to `BAD_REQUEST`, an
  unowned item mapped to `NOT_FOUND`, and — in the file that otherwise asserts what
  guests cannot do — that a guest can save and read their list.
- **Unit (web):** the cache transforms, the empty-state copy branches, and the `s`
  predicate including its text-field exemption.
- **Playwright (`e2e/saved.spec.ts`), 12 cases:** the destination and its count,
  saving from the list, three consecutive clicks leaving one row, removal with a
  working undo that restores position, both sorts producing opposite orders, marked
  terms and the tally, both empty states, `/` focus, `s` staying an ordinary character
  in the search field, and the reader saving by button and by `s`.

Bookmark survival across a feed refresh was already covered by
`feed-repository.integration.test.ts`, on both the re-upsert path and the alias-merge
path, so it needed no new test — the upsert is `onConflictDoUpdate` on the identity
keys, which preserves row ids, and the merge path only deletes the row it just
inserted.

## Out of scope

Offline queueing and reconciliation (PER-67); `j`/`k` list selection, the shortcut
help overlay, and the command palette (PER-48); bookmark folders or tags; exporting
the saved list; and any change to the `bookmark` schema.
