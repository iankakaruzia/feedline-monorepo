import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { Skeleton } from "@feedline-monorepo/ui/components/skeleton";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { createFileRoute, Link, useRouteContext } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { Bookmark, BookmarkX, LoaderCircle, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { EmptyState } from "@/components/empty-state";
import { FeedItemRow, ROW_INTRINSIC_SIZE } from "@/components/feed-item-row";
import { useGuestConversion } from "@/components/guest-conversion-provider";
import { LayoutSwitcher } from "@/components/layout-switcher";
import { subscribeToBookmarkChanges } from "@/lib/bookmark-channel";
import { getSavedScopeDetails } from "@/lib/bookmarks";
import { appendUniqueItems } from "@/lib/feed-items";
import { recordIndividualReadSuccessIntent } from "@/lib/read-state";
import { useBookmarkMutation } from "@/lib/use-bookmark-mutation";
import { useItemShortcuts } from "@/lib/use-item-shortcuts";
import { useLayoutPreference } from "@/lib/use-layout-preference";
import { queryClient, trpc } from "@/utils/trpc";

type SavedItem =
  inferRouterOutputs<AppRouter>["ingestion"]["savedItems"]["items"][number];

const PAGE_SIZE = 25;
const QUERY_DEBOUNCE_MS = 200;
const MAX_QUERY_LENGTH = 256;

const SORT_OPTIONS = [
  { value: "saved", label: "Date saved" },
  { value: "published", label: "Date published" },
] as const;

export const Route = createFileRoute("/_auth/saved")({
  // A hand-edited or stale link should still land on a usable list, so each param
  // falls back to unset on its own rather than failing the route.
  validateSearch: z.object({
    q: z.string().max(MAX_QUERY_LENGTH).optional().catch(undefined),
    sort: z.enum(["saved", "published"]).optional().catch(undefined),
  }),
  component: SavedRoute,
});

function SavedRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { session } = useRouteContext({ from: "/_auth" });
  const { recordArticleRead } = useGuestConversion();
  const layout = useLayoutPreference();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(search.q ?? "");
  const [failedIcons, setFailedIcons] = useState<Set<string>>(() => new Set());
  const [actionMessage, setActionMessage] = useState("");

  const committedQuery = search.q?.trim() ?? "";
  const sort = search.sort ?? "saved";
  const isGuest = session.data?.user.isAnonymous === true;

  const savedOptions = trpc.ingestion.savedItems.infiniteQueryOptions(
    {
      limit: PAGE_SIZE,
      sort,
      query: committedQuery || undefined,
    },
    { getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined },
  );
  const savedQuery = useInfiniteQuery(savedOptions);

  useEffect(() => {
    setDraft(search.q ?? "");
  }, [search.q]);

  // Typing replaces the current history entry so a search does not bury the page the
  // reader came from; committing with Enter adds a normal entry worth going back to.
  useEffect(() => {
    const next = draft.trim();
    if (next === (search.q ?? "")) return;
    const timer = setTimeout(() => {
      void navigate({
        replace: true,
        search: (previous) => ({ ...previous, q: next || undefined }),
      });
    }, QUERY_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, search.q, navigate]);

  useEffect(
    () =>
      subscribeToBookmarkChanges(() => {
        void queryClient.invalidateQueries({
          queryKey: trpc.ingestion.savedItems.pathKey(),
        });
      }),
    [],
  );

  useItemShortcuts();

  // Unsaving from this list makes the row disappear, so this is the one surface where
  // the action needs an undo rather than just an obvious way to repeat it.
  const bookmark = useBookmarkMutation({
    onAnnounce: setActionMessage,
    onRemoved: ({ itemId, savedAt }) => {
      toast.success("Removed from Saved", {
        action: {
          label: "Undo",
          onClick: () =>
            bookmark.mutate({
              itemId,
              bookmarked: true,
              // Restores the row to where the reader last saw it, not to the top.
              savedAt: savedAt ?? undefined,
            }),
        },
      });
    },
  });

  const setReadStateMutation = useMutation({
    ...trpc.ingestion.setItemReadState.mutationOptions(),
    scope: { id: "feedline-read-state" },
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: savedOptions.queryKey });
      const previous = queryClient.getQueryData(savedOptions.queryKey);
      if (previous) {
        queryClient.setQueryData(savedOptions.queryKey, {
          ...previous,
          pages: previous.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === input.itemId
                ? { ...item, isRead: input.isRead }
                : item,
            ),
          })),
        });
      }
      return { previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(savedOptions.queryKey, context.previous);
      }
      setActionMessage(`Unable to update the item. ${error.message}`);
    },
    onSuccess: (_result, input) => {
      setActionMessage(
        input.isRead ? "Item marked as read." : "Item marked as unread.",
      );
      recordIndividualReadSuccessIntent(input.isRead, recordArticleRead);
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

  const items =
    savedQuery.data?.pages.reduce<SavedItem[]>(
      (current, page) => appendUniqueItems(current, page.items),
      [],
    ) ?? [];
  const firstPage = savedQuery.data?.pages[0];
  const savedCount = firstPage?.savedCount ?? 0;
  const matchCount = firstPage?.matchCount ?? 0;
  const scope = getSavedScopeDetails({
    query: committedQuery,
    savedCount,
    isGuest,
  });
  const isLoadingList = savedQuery.isPending || layout.isPending;
  const isAppending = savedQuery.isFetchingNextPage;

  const clearSearch = () => {
    setDraft("");
    void navigate({ search: ({ sort: current }) => ({ sort: current }) });
    inputRef.current?.focus();
  };

  return (
    <section
      aria-labelledby="saved-title"
      className="mx-auto w-full max-w-(--feed-max-width) px-4 py-8 sm:px-6 lg:px-8"
    >
      <header className="mb-6">
        <p className="mb-2 font-medium text-primary text-xs uppercase tracking-[0.16em]">
          Reading desk
        </p>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1
              className="font-semibold text-2xl tracking-tight sm:text-3xl"
              id="saved-title"
            >
              Saved
            </h1>
            <p className="mt-2 text-muted-foreground text-sm">
              {scope.description}
            </p>
          </div>
          <p className="text-muted-foreground text-sm tabular-nums">
            {savedCount} saved
            {committedQuery ? ` · ${matchCount} matching` : ""}
          </p>
        </div>
      </header>

      <search>
        <form
          className="relative"
          onSubmit={(event) => {
            event.preventDefault();
            void navigate({
              search: (previous) => ({
                ...previous,
                q: draft.trim() || undefined,
              }),
            });
          }}
        >
          <label className="sr-only" htmlFor={inputId}>
            Search your saved items
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
            size={18}
          />
          <input
            autoComplete="off"
            className="h-12 w-full rounded-md border bg-background pr-12 pl-10 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:appearance-none"
            data-search-input
            id={inputId}
            maxLength={MAX_QUERY_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Search your saved items…"
            ref={inputRef}
            spellCheck={false}
            type="search"
            value={draft}
          />
          {draft ? (
            <button
              aria-label="Clear search"
              className="absolute top-1/2 right-2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={clearSearch}
              type="button"
            >
              <X aria-hidden="true" size={16} />
            </button>
          ) : (
            <kbd className="absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border bg-muted px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground sm:block">
              /
            </kbd>
          )}
        </form>
      </search>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <fieldset className="min-w-0">
          <legend className="sr-only">Order saved items</legend>
          <div className="inline-flex rounded-md border bg-background p-0.5">
            {SORT_OPTIONS.map((option) => (
              <label
                className="relative inline-flex min-h-11 cursor-pointer items-center rounded-sm px-3 font-medium text-muted-foreground text-sm transition-colors hover:text-foreground has-[:checked]:bg-accent has-[:checked]:text-accent-foreground has-[:focus-visible]:outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-1 has-[:focus-visible]:ring-offset-background"
                key={option.value}
              >
                <input
                  checked={sort === option.value}
                  className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-sm opacity-0"
                  name="saved-sort"
                  onChange={() =>
                    navigate({
                      search: (previous) => ({
                        ...previous,
                        sort: option.value,
                      }),
                    })
                  }
                  type="radio"
                  value={option.value}
                />
                <span className="pointer-events-none">{option.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <LayoutSwitcher
          disabled={layout.isPending}
          onChange={layout.setLayout}
          splitUnavailable={layout.isSplitUnavailable}
          value={layout.preferred}
        />
      </div>

      <div aria-live="polite" className="sr-only" role="status">
        {isLoadingList
          ? "Loading saved items…"
          : isAppending
            ? "Loading more saved items…"
            : ""}
      </div>
      <div aria-live="polite" className="sr-only" role="status">
        {actionMessage}
      </div>

      {isLoadingList ? <SavedSkeleton /> : null}

      {!isLoadingList && savedQuery.isError && items.length === 0 ? (
        <EmptyState
          actions={
            <button
              className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
              onClick={() => savedQuery.refetch()}
              type="button"
            >
              Try again
            </button>
          }
          className="mt-8"
          description="Your saved items could not be loaded. Nothing has been removed — try again to reconnect."
          icon={BookmarkX}
          title="Saved items are unavailable"
        />
      ) : null}

      {!isLoadingList && !savedQuery.isError && items.length === 0 ? (
        <EmptyState
          actions={
            scope.isSearching ? (
              <button
                className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
                onClick={clearSearch}
                type="button"
              >
                Show all saved items
              </button>
            ) : (
              <Link
                className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90"
                to="/dashboard"
                search={{}}
              >
                Browse your items
              </Link>
            )
          }
          className="mt-8"
          description={scope.emptyDescription}
          icon={scope.isSearching ? BookmarkX : Bookmark}
          title={scope.emptyTitle}
        />
      ) : null}

      {items.length > 0 ? (
        <ul
          aria-label="Saved items"
          className="@container mt-6 divide-y divide-border border-y"
        >
          {items.map((item, index) => (
            <FeedItemRow
              destination={{}}
              highlight={
                committedQuery
                  ? {
                      titleHighlight: item.titleHighlight,
                      summaryHighlight: item.summaryHighlight,
                    }
                  : undefined
              }
              iconFailed={failedIcons.has(item.id)}
              index={index}
              item={{ ...item, summary: item.summaryHighlight }}
              key={item.id}
              onBookmarkChange={(isBookmarked) =>
                bookmark.toggle(item.id, isBookmarked)
              }
              onIconError={() =>
                setFailedIcons((current) => new Set(current).add(item.id))
              }
              onReadStateChange={(isRead) =>
                setReadStateMutation.mutate({ itemId: item.id, isRead })
              }
              variant={layout.rowVariant}
            />
          ))}
        </ul>
      ) : null}

      {savedQuery.isFetchNextPageError ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-3 text-sm"
          role="alert"
        >
          <span>Unable to load more saved items. Try again.</span>
          <button
            className="min-h-11 rounded-md border px-3 font-medium hover:bg-muted"
            onClick={() => savedQuery.fetchNextPage()}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : null}

      {items.length > 0 && savedQuery.hasNextPage ? (
        <div className="mt-8 flex justify-center">
          <button
            aria-busy={isAppending}
            className="inline-flex min-h-11 min-w-36 items-center justify-center gap-2 rounded-md border px-4 font-medium text-sm hover:bg-muted disabled:cursor-wait disabled:opacity-60"
            disabled={isAppending}
            onClick={() => savedQuery.fetchNextPage()}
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

      {items.length > 0 && !savedQuery.hasNextPage && !isAppending ? (
        <p
          className="mt-8 text-center text-muted-foreground text-sm"
          role="status"
        >
          {committedQuery
            ? "That is every saved item matching this search."
            : "That is everything you have saved."}
        </p>
      ) : null}
    </section>
  );
}

function SavedSkeleton() {
  return (
    <ul
      aria-label="Loading saved items"
      className="mt-6 divide-y divide-border border-y"
    >
      {Array.from({ length: 5 }, (_, index) => (
        <li
          className="grid grid-cols-[0.5rem_1.75rem_minmax(0,1fr)] gap-3 py-5 sm:grid-cols-[0.5rem_7rem_minmax(0,1fr)_auto] sm:gap-5"
          key={index}
          style={{ containIntrinsicSize: ROW_INTRINSIC_SIZE.standard }}
        >
          <Skeleton className="size-2 rounded-full" />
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
