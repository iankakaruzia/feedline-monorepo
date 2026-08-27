import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { Skeleton } from "@feedline-monorepo/ui/components/skeleton";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { Globe2, LoaderCircle } from "lucide-react";
import { useState } from "react";
import {
  appendUniqueItems,
  type FeedItemDestination,
  formatFeedDate,
  getExcerpt,
  getScopeDetails,
  getSourceTitle,
} from "@/lib/feed-items";
import { trpc } from "@/utils/trpc";

const PAGE_SIZE = 25;

type FeedItem =
  inferRouterOutputs<AppRouter>["ingestion"]["items"]["items"][number];

export function FeedItemList({
  destination,
}: {
  destination: FeedItemDestination;
}) {
  const navigation = useQuery(trpc.ingestion.navigation.queryOptions());
  const itemsQuery = useInfiniteQuery(
    trpc.ingestion.items.infiniteQueryOptions(
      { limit: PAGE_SIZE, ...destination },
      { getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined },
    ),
  );
  const [failedIcons, setFailedIcons] = useState<Set<string>>(() => new Set());

  const items =
    itemsQuery.data?.pages.reduce<FeedItem[]>(
      (current, page) => appendUniqueItems(current, page.items),
      [],
    ) ?? [];
  const isAppending = itemsQuery.isFetchingNextPage;
  const appendError = itemsQuery.isFetchNextPageError
    ? "Unable to load more items. Try again."
    : null;
  const nextCursor = itemsQuery.hasNextPage;
  const scope = getScopeDetails(destination, navigation.data);
  const firstPage = itemsQuery.data?.pages[0];
  const itemCount = firstPage?.itemCount ?? 0;
  const unreadCount = firstPage?.unreadCount ?? 0;

  return (
    <section
      className="mx-auto w-full max-w-(--feed-max-width) px-4 py-8 sm:px-6 lg:px-8"
      aria-labelledby="items-title"
    >
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 font-medium text-primary text-xs uppercase tracking-[0.16em]">
            Reading desk
          </p>
          <h1
            id="items-title"
            className="font-semibold text-2xl tracking-tight sm:text-3xl"
          >
            {scope.title}
          </h1>
          <p className="mt-2 text-muted-foreground text-sm">
            {scope.description}
          </p>
        </div>
        <p className="text-muted-foreground text-sm tabular-nums">
          {itemCount} items · {unreadCount} unread
        </p>
      </header>

      <div className="sr-only" aria-live="polite" role="status">
        {itemsQuery.isPending
          ? "Loading items…"
          : isAppending
            ? "Loading more items…"
            : (appendError ?? "")}
      </div>

      {itemsQuery.isPending ? <FeedListSkeleton /> : null}

      {itemsQuery.isError && items.length === 0 ? (
        <div className="grid min-h-48 place-items-center rounded-lg border border-dashed p-6 text-center">
          <div>
            <h2 className="font-medium text-lg">The feed is unavailable</h2>
            <p className="mt-2 text-muted-foreground text-sm">
              Your saved items could not be loaded. Try again to reconnect.
            </p>
            <button
              className="mt-4 inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
              type="button"
              onClick={() => itemsQuery.refetch()}
            >
              Try again
            </button>
          </div>
        </div>
      ) : null}

      {!itemsQuery.isPending && !itemsQuery.isError && items.length === 0 ? (
        <div className="grid min-h-56 place-items-center rounded-lg border border-dashed p-6 text-center">
          <div>
            <h2 className="font-medium text-lg">{scope.emptyTitle}</h2>
            <p className="mt-2 max-w-sm text-muted-foreground text-sm">
              {scope.emptyDescription}
            </p>
            <Link
              className="mt-4 inline-flex min-h-11 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90"
              to={scope.isFiltered ? "/dashboard" : "/feeds"}
            >
              {scope.isFiltered ? "View all items" : "Manage feeds"}
            </Link>
          </div>
        </div>
      ) : null}

      {items.length > 0 ? (
        <ul
          className="divide-y divide-border border-y"
          aria-label={`${scope.title} feed items`}
        >
          {items.map((item, index) => (
            <FeedItemRow
              item={item}
              index={index}
              iconFailed={failedIcons.has(item.id)}
              onIconError={() =>
                setFailedIcons((current) => {
                  const next = new Set(current);
                  next.add(item.id);
                  return next;
                })
              }
              key={item.id}
            />
          ))}
        </ul>
      ) : null}

      {appendError ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-3 text-sm"
          role="alert"
        >
          <span>{appendError}</span>
          <button
            className="min-h-11 rounded-md border px-3 font-medium hover:bg-muted"
            type="button"
            onClick={() => itemsQuery.fetchNextPage()}
          >
            Try again
          </button>
        </div>
      ) : null}

      {items.length > 0 && nextCursor ? (
        <div className="mt-8 flex justify-center">
          <button
            className="inline-flex min-h-11 min-w-36 items-center justify-center gap-2 rounded-md border px-4 font-medium text-sm hover:bg-muted disabled:cursor-wait disabled:opacity-60"
            type="button"
            disabled={isAppending}
            aria-busy={isAppending}
            onClick={() => itemsQuery.fetchNextPage()}
          >
            {isAppending ? (
              <LoaderCircle
                className="animate-spin"
                aria-hidden="true"
                size={16}
              />
            ) : null}
            {isAppending ? "Loading…" : "Load more"}
          </button>
        </div>
      ) : null}

      {items.length > 0 && !nextCursor && !isAppending ? (
        <p
          className="mt-8 text-center text-muted-foreground text-sm"
          role="status"
        >
          You’re caught up.
        </p>
      ) : null}
    </section>
  );
}

function FeedItemRow({
  item,
  index,
  iconFailed,
  onIconError,
}: {
  item: FeedItem;
  index: number;
  iconFailed: boolean;
  onIconError: () => void;
}) {
  const date = formatFeedDate(item.publishedAt ?? item.receivedAt);
  const sourceTitle = getSourceTitle(null, item.sourceTitle);
  const title = item.title || "Untitled item";

  return (
    <li
      className={`grid grid-cols-[2rem_minmax(0,1fr)] gap-3 py-5 sm:grid-cols-[7.5rem_minmax(0,1fr)_auto] sm:gap-5 ${item.isRead ? "text-muted-foreground" : ""}`}
      style={{ contentVisibility: "auto", containIntrinsicSize: "0 148px" }}
    >
      <div className="flex items-start justify-center pt-1 sm:justify-start">
        {item.iconUrl && !iconFailed ? (
          <img
            className="size-5 rounded object-contain"
            src={item.iconUrl}
            alt=""
            width="20"
            height="20"
            loading={index < 10 ? "eager" : "lazy"}
            onError={onIconError}
          />
        ) : (
          <Globe2
            className="text-muted-foreground"
            aria-hidden="true"
            size={20}
          />
        )}
      </div>
      <div className="min-w-0">
        <p className="truncate font-medium text-primary text-xs uppercase tracking-[0.12em]">
          {sourceTitle}
        </p>
        <h2 className="mt-2 text-base leading-snug sm:text-lg">
          {item.itemUrl ? (
            <a
              className={`font-medium underline decoration-transparent underline-offset-4 transition-[color,text-decoration-color] hover:text-primary hover:decoration-current ${item.isRead ? "" : "text-foreground"}`}
              href={item.itemUrl}
              target="_blank"
              rel="noreferrer"
            >
              {title}
            </a>
          ) : (
            <span className={item.isRead ? "" : "text-foreground"}>
              {title}
            </span>
          )}
        </h2>
        <p className="mt-2 line-clamp-2 text-sm leading-relaxed">
          {getExcerpt(item.summary)}
        </p>
        <span className="sr-only">{item.isRead ? "Read" : "Unread"}</span>
      </div>
      <time
        className="col-start-2 text-muted-foreground text-xs sm:col-start-auto sm:pt-1 sm:text-right"
        dateTime={new Date(item.publishedAt ?? item.receivedAt).toISOString()}
        title={date.full}
      >
        <span className="sr-only">{date.full}</span>
        {date.relative}
      </time>
    </li>
  );
}

function FeedListSkeleton() {
  return (
    <ul
      className="divide-y divide-border border-y"
      aria-label="Loading feed items"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <li
          className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3 py-5 sm:grid-cols-[7.5rem_minmax(0,1fr)_auto] sm:gap-5"
          key={index}
        >
          <Skeleton className="size-5 rounded" />
          <div className="space-y-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </li>
      ))}
    </ul>
  );
}
