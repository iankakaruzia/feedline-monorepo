# PER-41 Mixed-Source Feed List Design

**Status:** Approved by the product owner on 2026-08-26

## Outcome

Make the authenticated dashboard the calm, chronological “All Items” reading surface. Move the existing feed subscription and category management controls to a dedicated `/feeds` page so browsing and administration have separate jobs.

This design implements PER-41 only. Feed/category filters, persistent read-state mutations, article reader behavior, and layout switching remain owned by their linked follow-up issues while this slice provides the list contract they can build on.

## Source Requirements

- Linear issue: [PER-41](https://linear.app/ikro-personal/issue/PER-41/build-the-mixed-source-feed-list-with-cursor-pagination)
- Core requirements, Content Browsing: [Linear document](https://linear.app/ikro-personal/document/spec-core-requirements-e37981c15449)
- Technical requirements: [Linear document](https://linear.app/ikro-personal/document/spec-technical-requirements-361211e9f2e4)
- UI/UX patterns: [Linear document](https://linear.app/ikro-personal/document/guidance-uiux-patterns-de5d1e0ae0f8)
- Accessibility: [Linear document](https://linear.app/ikro-personal/document/guidance-accessibility-c11dc48dff34)
- Brand kit: [Linear document](https://linear.app/ikro-personal/document/guidance-brand-kit-700a2da53b8b)

## Architecture

### Routes

- `/dashboard` becomes the default All Items route and renders the mixed-source feed list.
- `/feeds` renders the existing feed subscription, health, category, and preference management experience with behavior preserved.
- The application shell remains shared. The sidebar’s primary destination becomes All Items, with a separate Feeds management destination.

The route split is intentionally structural rather than a conditional mode inside one large route component. This preserves the existing management interactions and gives later browsing work a focused surface.

### Server query

Add `feedRepository.listItems(ownerId, input)` and expose it as the protected `ingestion.items` tRPC query. The query joins:

1. Owner-scoped `subscription` rows.
2. Canonical `feed` rows.
3. Their `feedItem` rows.
4. Optional owner-scoped `itemReadState` rows.

The projection contains only list data: item ID, title, summary, item URL, publication/received timestamps, feed ID, source title, icon URL, and read state. It must not select `contentHtml`.

The source title is `subscription.customTitle ?? feed.title`. Missing summaries, icons, dates, and other optional metadata are represented as nullable fields and receive user-facing fallbacks at the presentation boundary.

### Ordering and cursor

The default order is deterministic and reverse chronological:

- Items with a publication date sort before items without one.
- Dated items sort by `publishedAt DESC`, then `receivedAt DESC`, then `id DESC`.
- Undated items sort by `receivedAt DESC`, then `id DESC`.

The cursor is opaque to the browser and encodes the complete last-row key, including the null-date branch. The repository validates the cursor before querying and applies a strict keyset predicate, never offset pagination. A malformed cursor is a `BAD_REQUEST` error with a plain-language message; an empty page returns `items: []` and `nextCursor: null`.

The input accepts an optional cursor and a bounded limit. The server clamps or rejects values outside the supported range rather than allowing an unbounded list request. The response is:

```ts
{
  items: Array<{
    id: string;
    feedId: string;
    title: string;
    summary: string | null;
    itemUrl: string | null;
    publishedAt: Date | null;
    receivedAt: Date;
    sourceTitle: string;
    iconUrl: string | null;
    isRead: boolean;
  }>;
  nextCursor: string | null;
}
```

### Client data flow

The dashboard fetches the first page with the tRPC query and stores appended pages using the query’s cursor as the page boundary. A Load more action requests only the next cursor and appends the returned items. Duplicate IDs are not appended if a retry or stale response repeats an already loaded row.

Existing rows remain visible while a subsequent request fails. The error state identifies the failed operation and provides a retry action. A successful append announces the number of new items and whether the list has ended.

## UI Design

The list follows the Feedline brand direction: a wide, quiet reading column with strong type hierarchy and hairline separators instead of a card grid. Each row is a semantic list item with a narrow source rail:

```text
All Items                                      24 unread
Everything from your feeds, newest first
----------------------------------------------------------------
[favicon]  SOURCE NAME                         2h ago
           Article title with readable wrapping
           A short plain-text excerpt that supports scanning…
----------------------------------------------------------------
```

The source rail makes mixed feeds distinguishable without adding decorative badges. Unread rows include both a visible marker/weight treatment and accessible “unread” text; read rows are de-emphasized but remain present. Favicon images are 20px with explicit dimensions, lazy loading below the initial viewport, empty alt text, and a neutral fallback when loading fails.

Dates render as a visible relative label in the user’s locale and a full date through the `<time>` element’s accessible label/title. Long titles and excerpts wrap within a `min-w-0` content column. Article links are real anchors and open the original item in a new tab when a URL exists.

The page uses existing Inter tokens and brand colors. It does not introduce a second card system or new global tokens. The signature detail is the source rail, which encodes the mixed-feed nature of the view and stays visually subordinate to title and excerpt.

## Loading, Empty, and Error States

- Initial loading renders geometry-matched skeleton rows with an announced “Loading items…” status.
- Loading more disables only the Load more control and renders a compact inline skeleton below existing rows.
- An empty All Items state explains that no subscribed sources have items and links to `/feeds` to add a feed.
- A terminal state replaces Load more with “You’re caught up” and an accessible end-of-list announcement.
- Query errors preserve loaded rows when possible and provide a retry action. Initial errors include a route-level empty error panel.
- Missing or broken source images fall back to a neutral icon and never affect row layout.

All controls use visible focus styles, minimum touch targets, semantic buttons/links, and live-region announcements. The list must not introduce keyboard traps, motion that ignores reduced-motion settings, or color-only state indicators.

## Performance and Data Safety

- Query pages are bounded and select no article bodies.
- The existing keyset-oriented date indexes are reused; add only a migration/index if query-plan verification demonstrates the owner-to-item join needs one.
- The DOM remains responsive for 100+ rows by using stable row markup and `content-visibility: auto` on below-fold rows if needed; no eager image loading.
- Every query uses the server-derived `ownerId` from protected context. Client-supplied owner IDs are not accepted.
- A slow or failed feed refresh cannot block already persisted items from another source.

## Testing Strategy

### Repository and API

- Unit-test cursor encoding/decoding, malformed cursor rejection, dated/undated ordering, repeated timestamps, and strict boundary behavior.
- Integration-test owner isolation, custom source titles, nullable metadata, read-state joins, empty pages, and pages crossing the dated/undated boundary using PostgreSQL.
- Exercise the tRPC input limit and invalid cursor error contract.

### Web

- Test initial list rendering, source/title/time/excerpt content, read-state text, favicon fallback, skeletons, empty/error/end states, and Load more append behavior.
- Verify no duplicate rows after repeated pagination and that existing rows remain visible after a later-page failure.
- Check keyboard focus, live announcements, responsive layout, 200% zoom, reduced motion, and 100+ item rendering in browser coverage.

### Commands

Use the repository gates from `README.md`: `pnpm lint`, `pnpm check-types`, `pnpm test:unit`, `pnpm build`, `pnpm dist:guard`, targeted integration tests, and the relevant Playwright tests.
