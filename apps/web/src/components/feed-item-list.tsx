import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { Skeleton } from "@feedline-monorepo/ui/components/skeleton";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { Globe2, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  appendUniqueItems,
  type FeedItemDestination,
  formatFeedDate,
  getExcerpt,
  getFeedItemLink,
  getScopeDetails,
  getSourceTitle,
} from "@/lib/feed-items";
import { updateReadStateData } from "@/lib/read-state";
import { queryClient, trpc } from "@/utils/trpc";

const PAGE_SIZE = 25;

type FeedItem =
  inferRouterOutputs<AppRouter>["ingestion"]["items"]["items"][number];
type FeedItemPage = inferRouterOutputs<AppRouter>["ingestion"]["items"];
type FeedItemQueryData = {
  pages: FeedItemPage[];
  pageParams: (string | null)[];
};

export function FeedItemList({
  destination,
}: {
  destination: FeedItemDestination;
}) {
  const navigation = useQuery(trpc.ingestion.navigation.queryOptions());
  const itemsOptions = trpc.ingestion.items.infiniteQueryOptions(
    { limit: PAGE_SIZE, ...destination },
    { getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined },
  );
  const itemsQuery = useInfiniteQuery(itemsOptions);
  const [failedIcons, setFailedIcons] = useState<Set<string>>(() => new Set());
  const [actionMessage, setActionMessage] = useState("");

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

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("feedline-read-state");
    channel.onmessage = () => {
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.items.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    };
    return () => channel.close();
  }, []);

  const broadcastReadStateChange = () => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("feedline-read-state");
    channel.postMessage({ changedAt: Date.now() });
    channel.close();
  };

  const setReadStateMutation = useMutation({
    ...trpc.ingestion.setItemReadState.mutationOptions(),
    scope: { id: "feedline-read-state" },
    onMutate: async (input) => {
      await queryClient.cancelQueries({
        queryKey: trpc.ingestion.items.queryKey(),
      });
      const previous = queryClient.getQueriesData<FeedItemQueryData>({
        queryKey: trpc.ingestion.items.queryKey(),
      });
      for (const [queryKey, data] of previous) {
        if (!data) continue;
        queryClient.setQueryData(
          queryKey,
          updateReadStateData(data, input.itemId, input.isRead),
        );
      }
      return { previous };
    },
    onError: (error, _input, context) => {
      for (const [queryKey, data] of context?.previous ?? []) {
        queryClient.setQueryData(queryKey, data);
      }
      setActionMessage(`Unable to update the item. ${error.message}`);
    },
    onSuccess: (_result, input) => {
      setActionMessage(
        input.isRead ? "Item marked as read." : "Item marked as unread.",
      );
      broadcastReadStateChange();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.items.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
  });

  const undoMutation = useMutation({
    ...trpc.ingestion.undoReadState.mutationOptions(),
    scope: { id: "feedline-read-state" },
    onSuccess: (result) => {
      const label = result.restoredCount === 1 ? "item" : "items";
      setActionMessage(`${result.restoredCount} ${label} restored as unread.`);
      broadcastReadStateChange();
    },
    onError: (error) =>
      setActionMessage(`Unable to undo the action. ${error.message}`),
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.items.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
  });

  const markAllMutation = useMutation({
    ...trpc.ingestion.markAllAsRead.mutationOptions(),
    scope: { id: "feedline-read-state" },
    onMutate: async () => {
      await queryClient.cancelQueries({
        queryKey: trpc.ingestion.items.queryKey(),
      });
      const previous = queryClient.getQueryData<FeedItemQueryData>(
        itemsOptions.queryKey,
      );
      if (previous) {
        const changedIds = previous.pages.flatMap((page) =>
          page.items.filter((item) => !item.isRead).map((item) => item.id),
        );
        let nextData = previous;
        for (const itemId of changedIds) {
          nextData = updateReadStateData(nextData, itemId, true);
        }
        const [firstPage, ...restPages] = nextData.pages;
        if (firstPage) {
          nextData = {
            ...nextData,
            pages: [{ ...firstPage, unreadCount: 0 }, ...restPages],
          };
        }
        queryClient.setQueryData(itemsOptions.queryKey, nextData);
      }
      return { previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(itemsOptions.queryKey, context.previous);
      }
      setActionMessage(`Unable to mark items as read. ${error.message}`);
    },
    onSuccess: (result) => {
      const count = result.changedCount;
      const label = count === 1 ? "item" : "items";
      const operationId = result.operationId;
      setActionMessage(`${count} ${label} marked as read.`);
      toast.success(
        `${count} ${label} marked as read`,
        operationId
          ? {
              action: {
                label: "Undo",
                onClick: () =>
                  undoMutation.mutate({
                    operationId,
                  }),
              },
            }
          : undefined,
      );
      broadcastReadStateChange();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.items.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
  });

  const markAllAsRead = () => {
    if (unreadCount === 0 || markAllMutation.isPending) return;
    const countLabel = `${unreadCount} ${unreadCount === 1 ? "unread item" : "unread items"}`;
    if (!window.confirm(`Mark all ${countLabel} in ${scope.title} as read?`))
      return;
    markAllMutation.mutate(destination);
  };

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
              destination={destination}
              index={index}
              onReadStateChange={(isRead) =>
                setReadStateMutation.mutate({ itemId: item.id, isRead })
              }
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

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          className="inline-flex min-h-11 items-center rounded-md border px-3 font-medium text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          type="button"
          disabled={unreadCount === 0 || markAllMutation.isPending}
          aria-busy={markAllMutation.isPending}
          onClick={markAllAsRead}
        >
          {markAllMutation.isPending ? "Marking…" : "Mark all as read"}
        </button>
      </div>

      <div className="sr-only" aria-live="polite" role="status">
        {actionMessage}
      </div>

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
  destination,
  index,
  iconFailed,
  onIconError,
  onReadStateChange,
}: {
  item: FeedItem;
  destination: FeedItemDestination;
  index: number;
  iconFailed: boolean;
  onIconError: () => void;
  onReadStateChange: (isRead: boolean) => void;
}) {
  const date = formatFeedDate(item.publishedAt ?? item.receivedAt);
  const sourceTitle = getSourceTitle(null, item.sourceTitle);
  const title = item.title || "Untitled item";
  const itemLink = getFeedItemLink(item);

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
          {itemLink.type === "internal" ? (
            <Link
              className={`font-medium underline decoration-transparent underline-offset-4 transition-[color,text-decoration-color] hover:text-primary hover:decoration-current ${item.isRead ? "" : "text-foreground"}`}
              to={itemLink.to}
              params={{ itemId: itemLink.itemId }}
              search={{
                category: destination.categoryId,
                feed: destination.feedId,
              }}
              onClick={() => {
                if (!item.isRead) onReadStateChange(true);
              }}
            >
              {title}
            </Link>
          ) : itemLink.href ? (
            <a
              className={`font-medium underline decoration-transparent underline-offset-4 transition-[color,text-decoration-color] hover:text-primary hover:decoration-current ${item.isRead ? "" : "text-foreground"}`}
              href={itemLink.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                if (!item.isRead) onReadStateChange(true);
              }}
            >
              {title}
            </a>
          ) : (
            <span className={item.isRead ? "" : "text-foreground"}>
              {title}
            </span>
          )}
        </h2>
        <button
          className="mt-3 inline-flex min-h-11 items-center rounded-md border px-3 font-medium text-xs hover:bg-muted"
          type="button"
          aria-label={
            item.isRead ? `Mark ${title} as unread` : `Mark ${title} as read`
          }
          onClick={() => onReadStateChange(!item.isRead)}
        >
          {item.isRead ? "Mark unread" : "Mark read"}
        </button>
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
