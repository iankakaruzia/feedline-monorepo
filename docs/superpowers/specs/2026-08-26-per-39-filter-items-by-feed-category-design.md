# PER-39 Filter Items By Feed And Category Design

## Outcome

Let users narrow persisted feed items by All Items, category, or individual feed without downloading irrelevant rows. Filters remain owner-scoped, participate in keyset pagination, and are represented in browser history.

## Architecture

The existing `ingestion.items` query gains optional `feedId` and `categoryId` destinations, with validation preventing both from being supplied together. The repository applies the destination predicate before ordering and pagination, and returns exact item and unread counts for that same scope. The opaque cursor includes its destination so a cursor cannot silently skip rows after a filter change.

The dashboard stores the destination in validated TanStack Router search params: no params means All Items, `category=<uuid>` selects a category, and `feed=<uuid>` selects a feed. The destination is part of the TanStack Query key, so every filter has an independent first page and changing filters cannot reuse a stale cursor. Sidebar destinations are real links, preserving browser back/forward behavior.

## Query Contract

```ts
type ItemDestination =
  | { feedId?: undefined; categoryId?: undefined }
  | { feedId: string; categoryId?: undefined }
  | { feedId?: undefined; categoryId: string };

type ItemPage = {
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
  itemCount: number;
  unreadCount: number;
};
```

All database predicates include the protected owner ID. Feed scopes match `subscription.feedId`; category scopes match `subscription.categoryId`; deleted or unknown destinations naturally return an empty scope. Counts use the same joins and owner read-state semantics as the item query. Existing feed-item ordering indexes and `subscription_owner_category_feed_idx` are reused unless query-plan verification proves otherwise.

## UI Behavior

The dashboard title and supporting copy identify the active scope, for example `Frontend` or `Design Desk`. The count displays exact values from the server rather than counting only loaded pages. Filtered empty states explain that the selected scope has no items and provide a direct route back to All Items or feed management when appropriate. Initial errors show a retry action; later-page errors preserve loaded rows.

Category and feed navigation entries expose item and unread counts, use active URL state, and remain keyboard accessible. All existing skeleton, focus, responsive, favicon fallback, and reduced-motion behavior is preserved.

## Testing

- Repository integration tests cover feed/category filtering, owner isolation, exact counts, empty scopes, deleted destinations, stale cross-filter cursors, and pagination boundaries.
- API tests cover filter validation and invalid-cursor errors.
- Web tests cover scope labels, query wiring, empty/error states, and navigation links.
- Playwright tests cover filter switching, browser history, empty categories, stale destinations, mobile layout, and filtered pagination.
- Run `pnpm lint`, `pnpm check-types`, `pnpm test:unit`, targeted integration tests, `pnpm build`, `pnpm dist:guard`, and relevant Playwright tests.
