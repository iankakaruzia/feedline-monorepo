import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { Skeleton } from "@feedline-monorepo/ui/components/skeleton";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { Inbox, LoaderCircle, RssIcon, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { FeedHealthNotice } from "@/components/feed-health-notice";
import { FeedItemRow, ROW_INTRINSIC_SIZE } from "@/components/feed-item-row";
import { useGuestConversion } from "@/components/guest-conversion-provider";
import { LayoutSwitcher } from "@/components/layout-switcher";
import { NewItemsBanner } from "@/components/new-items-banner";
import { RefreshButton } from "@/components/refresh-button";
import { subscribeToBookmarkChanges } from "@/lib/bookmark-channel";
import {
  appendUniqueItems,
  type FeedItemDestination,
  formatFeedDate,
  getScopeDetails,
} from "@/lib/feed-items";
import type { FeedRowVariant } from "@/lib/layout-preference";
import {
  recordIndividualReadSuccessIntent,
  updateReadStateData,
} from "@/lib/read-state";
import { refreshProgressLabel } from "@/lib/refresh-status";
import { useBookmarkMutation } from "@/lib/use-bookmark-mutation";
import { useItemShortcuts } from "@/lib/use-item-shortcuts";
import { useLayoutPreference } from "@/lib/use-layout-preference";
import { usePreservedScroll } from "@/lib/use-preserved-scroll";
import { useScopedRefresh } from "@/lib/use-refresh";
import { countNavigationFeeds } from "@/lib/welcome";
import { queryClient, trpc } from "@/utils/trpc";

const PAGE_SIZE = 25;
const MAIN_SCROLL_CONTAINER = "main-content";

type FeedItem =
  inferRouterOutputs<AppRouter>["ingestion"]["items"]["items"][number];
type FeedItemPage = inferRouterOutputs<AppRouter>["ingestion"]["items"];
type FeedItemQueryData = {
  pages: FeedItemPage[];
  pageParams: (string | null)[];
};

export function FeedItemList({
  destination,
  isSplitPane = false,
  selectedItemId,
}: {
  destination: FeedItemDestination;
  /** True when this list is the left pane of the split view. */
  isSplitPane?: boolean;
  selectedItemId?: string;
}) {
  const layout = useLayoutPreference();
  const { recordArticleRead } = useGuestConversion();
  const navigation = useQuery(trpc.ingestion.navigation.queryOptions());
  const itemsOptions = trpc.ingestion.items.infiniteQueryOptions(
    { limit: PAGE_SIZE, ...destination },
    { getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined },
  );
  const itemsQuery = useInfiniteQuery(itemsOptions);
  const [failedIcons, setFailedIcons] = useState<Set<string>>(() => new Set());
  const [actionMessage, setActionMessage] = useState("");
  const paneRef = useRef<HTMLDivElement>(null);
  const refresh = useScopedRefresh(destination);

  useItemShortcuts();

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
  // Telling a reader they follow nothing is the one empty state that is wrong to
  // guess at, so it is claimed only from a loaded snapshot. If navigation failed,
  // assume they have feeds: "nothing has arrived yet" is harmless to an actual
  // newcomer, while "you follow nothing" is alarming to someone who does.
  // Telling a reader they follow nothing is the one empty state that is wrong to
  // guess at, and navigation can fail while the items query succeeds — they are
  // separate entries in the same batch. Without a snapshot, assume they have
  // feeds: "nothing has arrived yet" is harmless to an actual newcomer, while
  // "you follow nothing" is alarming to someone who does.
  const hasSubscriptions = navigation.data
    ? countNavigationFeeds(navigation.data) > 0
    : true;
  const scope = getScopeDetails(destination, navigation.data, hasSubscriptions);
  const firstPage = itemsQuery.data?.pages[0];
  const itemCount = firstPage?.itemCount ?? 0;
  const unreadCount = firstPage?.unreadCount ?? 0;

  const rowVariant = layout.rowVariant;
  // Navigation counts too: it decides which empty state renders, and the
  // dashboard guard stops warming its cache once onboarding has been offered,
  // so the items query really can resolve first.
  const isLoadingList = itemsQuery.isPending || layout.isPending;

  const getScrollContainer = useCallback(
    () =>
      isSplitPane
        ? paneRef.current
        : document.getElementById(MAIN_SCROLL_CONTAINER),
    [isSplitPane],
  );
  usePreservedScroll({
    key: `${layout.resolved}:${isSplitPane ? "pane" : "page"}`,
    getContainer: getScrollContainer,
    focusSelector: selectedItemId
      ? `[data-item-id="${CSS.escape(selectedItemId)}"]`
      : undefined,
  });

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("feedline-read-state");
    channel.onmessage = () => {
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.items.pathKey(),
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

  useEffect(
    () =>
      subscribeToBookmarkChanges(() => {
        void queryClient.invalidateQueries({
          queryKey: trpc.ingestion.items.pathKey(),
        });
      }),
    [],
  );

  const bookmark = useBookmarkMutation({ onAnnounce: setActionMessage });

  const setReadStateMutation = useMutation({
    ...trpc.ingestion.setItemReadState.mutationOptions(),
    scope: { id: "feedline-read-state" },
    onMutate: async (input) => {
      await queryClient.cancelQueries({
        queryKey: trpc.ingestion.items.pathKey(),
      });
      const previous = queryClient.getQueriesData<FeedItemQueryData>({
        queryKey: trpc.ingestion.items.pathKey(),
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
      recordIndividualReadSuccessIntent(input.isRead, recordArticleRead);
      broadcastReadStateChange();
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.items.pathKey(),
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
        queryKey: trpc.ingestion.items.pathKey(),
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
        queryKey: trpc.ingestion.items.pathKey(),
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
        queryKey: trpc.ingestion.items.pathKey(),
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

  const header = (
    <header
      className={
        isSplitPane
          ? "flex flex-col gap-3 border-b px-4 py-4"
          : "mb-8 flex flex-wrap items-end justify-between gap-4"
      }
    >
      <div className="min-w-0">
        {isSplitPane ? null : (
          <p className="mb-2 font-medium text-primary text-xs uppercase tracking-[0.16em]">
            Reading desk
          </p>
        )}
        <h1
          className={
            isSplitPane
              ? "truncate font-semibold text-lg tracking-tight"
              : "font-semibold text-2xl tracking-tight sm:text-3xl"
          }
          id="items-title"
        >
          {scope.title}
        </h1>
        {isSplitPane ? null : (
          <p className="mt-2 text-muted-foreground text-sm">
            {scope.description}
          </p>
        )}
      </div>
      <div
        className={
          isSplitPane
            ? "flex flex-wrap items-center justify-between gap-3"
            : "flex flex-wrap items-end justify-end gap-4"
        }
      >
        <p className="text-muted-foreground text-sm tabular-nums">
          {itemCount} items · {unreadCount} unread
          {refresh.lastUpdatedAt ? (
            <>
              {" · updated "}
              <time
                dateTime={new Date(refresh.lastUpdatedAt).toISOString()}
                title={formatFeedDate(refresh.lastUpdatedAt).full}
              >
                {formatFeedDate(refresh.lastUpdatedAt).relative}
              </time>
            </>
          ) : null}
        </p>
        <RefreshButton
          compact={isSplitPane}
          disabled={refresh.feedCount === 0}
          label={`Refresh ${scope.title}`}
          onRefresh={() => void refresh.refresh()}
          progress={refresh.progress}
        />
        <LayoutSwitcher
          disabled={layout.isPending}
          onChange={layout.setLayout}
          splitUnavailable={layout.isSplitUnavailable}
          value={layout.preferred}
        />
      </div>
    </header>
  );

  const body = (
    <>
      <div aria-live="polite" className="sr-only" role="status">
        {isLoadingList
          ? "Loading items…"
          : isAppending
            ? "Loading more items…"
            : (appendError ?? "")}
      </div>

      <div aria-live="polite" className="sr-only" role="status">
        {layout.isPending ? "" : layout.announcement}
      </div>

      <div aria-live="polite" className="sr-only" role="status">
        {refresh.progress
          ? refreshProgressLabel(refresh.progress)
          : refresh.announcement}
      </div>

      {isLoadingList ? null : (
        <NewItemsBanner
          count={refresh.newItemCount}
          onShow={refresh.showNewItems}
        />
      )}

      {destination.feedId ? (
        <FeedHealthNotice
          feedId={destination.feedId}
          onRefreshResult={setActionMessage}
        />
      ) : null}

      {isLoadingList ? <FeedListSkeleton variant={rowVariant} /> : null}

      {!isLoadingList && itemsQuery.isError && items.length === 0 ? (
        <EmptyState
          actions={
            <button
              className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
              onClick={() => itemsQuery.refetch()}
              type="button"
            >
              Try again
            </button>
          }
          className="min-h-48"
          description="Your saved items could not be loaded. Try again to reconnect."
          icon={RssIcon}
          title="The feed is unavailable"
        />
      ) : null}

      {!isLoadingList && !itemsQuery.isError && items.length === 0 ? (
        <EmptyState
          actions={
            scope.emptyReason === "no-subscriptions" ? (
              <>
                <Link
                  className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90"
                  to="/welcome"
                >
                  Choose starter feeds
                </Link>
                <Link
                  className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
                  to="/feeds"
                >
                  Add a feed
                </Link>
              </>
            ) : (
              <Link
                className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90"
                to={scope.isFiltered ? "/dashboard" : "/feeds"}
              >
                {scope.isFiltered ? "View all items" : "Manage feeds"}
              </Link>
            )
          }
          className="min-h-56"
          description={scope.emptyDescription}
          icon={scope.emptyReason === "no-subscriptions" ? Sparkles : Inbox}
          title={scope.emptyTitle}
        />
      ) : null}

      {items.length > 0 ? (
        <ul
          aria-label={`${scope.title} feed items`}
          className="@container divide-y divide-border border-y"
        >
          {items.map((item, index) => (
            <FeedItemRow
              destination={destination}
              iconFailed={failedIcons.has(item.id)}
              index={index}
              isSelected={item.id === selectedItemId}
              item={item}
              key={item.id}
              onIconError={() =>
                setFailedIcons((current) => {
                  const next = new Set(current);
                  next.add(item.id);
                  return next;
                })
              }
              onBookmarkChange={(isBookmarked) =>
                bookmark.toggle(item.id, isBookmarked)
              }
              onReadStateChange={(isRead) =>
                setReadStateMutation.mutate({ itemId: item.id, isRead })
              }
              variant={rowVariant}
            />
          ))}
        </ul>
      ) : null}

      {/* A bulk action with nothing to act on is clutter under an empty state,
          so it goes away with the list rather than sitting there disabled. */}
      {items.length > 0 ? (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            aria-busy={markAllMutation.isPending}
            className="inline-flex min-h-11 items-center rounded-md border px-3 font-medium text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            disabled={unreadCount === 0 || markAllMutation.isPending}
            onClick={markAllAsRead}
            type="button"
          >
            {markAllMutation.isPending ? "Marking…" : "Mark all as read"}
          </button>
        </div>
      ) : null}

      <div aria-live="polite" className="sr-only" role="status">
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
            onClick={() => itemsQuery.fetchNextPage()}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : null}

      {items.length > 0 && nextCursor ? (
        <div className="mt-8 flex justify-center">
          <button
            aria-busy={isAppending}
            className="inline-flex min-h-11 min-w-36 items-center justify-center gap-2 rounded-md border px-4 font-medium text-sm hover:bg-muted disabled:cursor-wait disabled:opacity-60"
            disabled={isAppending}
            onClick={() => itemsQuery.fetchNextPage()}
            type="button"
          >
            {isAppending ? (
              <LoaderCircle
                aria-hidden="true"
                className="animate-spin"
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
    </>
  );

  if (isSplitPane) {
    return (
      <section
        aria-labelledby="items-title"
        className="flex h-full min-h-0 w-full flex-col border-r"
      >
        {header}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8" ref={paneRef}>
          {body}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="items-title"
      className="mx-auto w-full max-w-(--feed-max-width) px-4 py-8 sm:px-6 lg:px-8"
    >
      {header}
      {body}
    </section>
  );
}

function FeedListSkeleton({ variant }: { variant: FeedRowVariant }) {
  const rows = variant === "compact" ? 12 : 6;

  return (
    <ul
      aria-label="Loading feed items"
      className="@container divide-y divide-border border-y"
    >
      {Array.from({ length: rows }, (_, index) => (
        <li
          className={
            variant === "compact"
              ? "flex min-h-11 items-center gap-2.5 py-2 pl-3"
              : "grid grid-cols-[0.5rem_1.75rem_minmax(0,1fr)] gap-3 py-5 sm:grid-cols-[0.5rem_7rem_minmax(0,1fr)_auto] sm:gap-5"
          }
          key={index}
          style={{ containIntrinsicSize: ROW_INTRINSIC_SIZE[variant] }}
        >
          {variant === "compact" ? (
            <>
              <Skeleton className="size-2 shrink-0 rounded-full" />
              <Skeleton className="size-4 shrink-0 rounded" />
              <Skeleton className="h-3 w-24 shrink-0" />
              <Skeleton className="h-3 w-full" />
            </>
          ) : (
            <>
              <Skeleton className="size-2 rounded-full" />
              <Skeleton className="size-5 rounded" />
              <div className="space-y-3">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-5 w-4/5" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
