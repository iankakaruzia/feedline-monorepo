import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { Skeleton } from "@feedline-monorepo/ui/components/skeleton";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { LoaderCircle, Search, SearchX, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { EmptyState } from "@/components/empty-state";
import { FeedItemRow, ROW_INTRINSIC_SIZE } from "@/components/feed-item-row";
import { useGuestConversion } from "@/components/guest-conversion-provider";
import { SearchFilterBar } from "@/components/search-filter-bar";
import { appendUniqueItems } from "@/lib/feed-items";
import { recordIndividualReadSuccessIntent } from "@/lib/read-state";
import {
  describeActiveFilters,
  resolveDateRange,
  type SearchFilters,
} from "@/lib/search-filters";
import { useBookmarkMutation } from "@/lib/use-bookmark-mutation";
import { useItemShortcuts } from "@/lib/use-item-shortcuts";
import { queryClient, trpc } from "@/utils/trpc";

type SearchResult =
  inferRouterOutputs<AppRouter>["ingestion"]["searchItems"]["items"][number];

const PAGE_SIZE = 25;
const QUERY_DEBOUNCE_MS = 200;
const MAX_QUERY_LENGTH = 256;

const SORT_OPTIONS = [
  { value: "relevance", label: "Relevance" },
  { value: "newest", label: "Newest" },
] as const;

export const Route = createFileRoute("/_auth/search")({
  // A hand-edited or stale link should land on a usable search page. Each param
  // falls back to unset on its own, and a combination the UI cannot produce — two
  // scopes at once, a preset beside a custom range, a range that ends before it
  // begins — drops the conflicting values rather than failing the route.
  validateSearch: z
    .object({
      q: z.string().max(MAX_QUERY_LENGTH).optional().catch(undefined),
      feed: z.uuid().optional().catch(undefined),
      category: z.uuid().optional().catch(undefined),
      uncategorized: z.literal(true).optional().catch(undefined),
      date: z.enum(["today", "7d", "30d", "1y"]).optional().catch(undefined),
      from: z.iso.date().optional().catch(undefined),
      to: z.iso.date().optional().catch(undefined),
      sort: z.enum(["relevance", "newest"]).optional().catch(undefined),
    })
    .transform((params) => {
      const scopes = [params.category, params.feed, params.uncategorized];
      const scoped =
        scopes.filter(Boolean).length > 1
          ? {
              ...params,
              category: undefined,
              feed: undefined,
              uncategorized: undefined,
            }
          : params;
      if (scoped.date) return { ...scoped, from: undefined, to: undefined };
      if (scoped.from && scoped.to && scoped.from > scoped.to) {
        return { ...scoped, from: undefined, to: undefined };
      }
      return scoped;
    }),
  component: SearchRoute,
});

/** Flips one result's read state in place, leaving every other page field alone. */
function setResultReadState<
  TPage extends { items: Array<{ id: string; isRead: boolean }> },
  TData extends { pages: TPage[] },
>(data: TData, itemId: string, isRead: boolean): TData {
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((item) =>
        item.id === itemId ? { ...item, isRead } : item,
      ),
    })),
  };
}

function SearchRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { recordArticleRead } = useGuestConversion();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(search.q ?? "");
  const [failedIcons, setFailedIcons] = useState<Set<string>>(() => new Set());
  const [actionMessage, setActionMessage] = useState("");

  const committedQuery = search.q?.trim() ?? "";
  const hasQuery = committedQuery.length > 0;

  // Presets resolve to calendar dates here rather than in the URL, so the query key
  // stays stable instead of moving with the clock. TanStack Router shares search
  // params structurally, so this only recomputes when a param actually changes.
  const dateRange = useMemo(() => resolveDateRange(search), [search]);

  const navigation = useQuery(trpc.ingestion.navigation.queryOptions());
  const searchOptions = trpc.ingestion.searchItems.infiniteQueryOptions(
    {
      query: committedQuery,
      limit: PAGE_SIZE,
      feedId: search.feed,
      categoryId: search.category,
      uncategorized: search.uncategorized,
      sort: search.sort ?? "relevance",
      ...dateRange,
    },
    {
      enabled: hasQuery,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const resultsQuery = useInfiniteQuery(searchOptions);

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

  // A search page with nothing to show is a page asking to be typed into. Arriving on
  // a shared result link is not, so focus is left where the reader put it.
  useEffect(() => {
    if (!search.q) inputRef.current?.focus();
  }, [search.q]);

  const updateFilters = (next: Partial<SearchFilters>) =>
    navigate({ search: (previous) => ({ ...previous, ...next }) });

  const clearFilters = () =>
    navigate({ search: ({ q, sort }) => ({ q, sort }) });

  const bookmark = useBookmarkMutation({ onAnnounce: setActionMessage });

  useItemShortcuts();

  const setReadStateMutation = useMutation({
    ...trpc.ingestion.setItemReadState.mutationOptions(),
    scope: { id: "feedline-read-state" },
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: searchOptions.queryKey });
      const previous = queryClient.getQueryData(searchOptions.queryKey);
      if (previous) {
        queryClient.setQueryData(
          searchOptions.queryKey,
          setResultReadState(previous, input.itemId, input.isRead),
        );
      }
      return { previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(searchOptions.queryKey, context.previous);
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
    resultsQuery.data?.pages.reduce<SearchResult[]>(
      (current, page) => appendUniqueItems(current, page.items),
      [],
    ) ?? [];
  const firstPage = resultsQuery.data?.pages[0];
  const totalCount = firstPage?.totalCount ?? 0;
  const truncated = firstPage?.truncated ?? false;
  const activeFilters = describeActiveFilters(search, {
    feeds: [
      ...(navigation.data?.categories.flatMap((category) => category.feeds) ??
        []),
      ...(navigation.data?.uncategorized.feeds ?? []),
    ],
    categories: navigation.data?.categories ?? [],
  });
  const isSearching = hasQuery && resultsQuery.isPending;
  const isAppending = resultsQuery.isFetchingNextPage;

  return (
    <section
      aria-labelledby="search-title"
      className="mx-auto w-full max-w-(--feed-max-width) px-4 py-8 sm:px-6 lg:px-8"
    >
      <header className="mb-6">
        <p className="mb-2 font-medium text-primary text-xs uppercase tracking-[0.16em]">
          Reading desk
        </p>
        <h1
          className="font-semibold text-2xl tracking-tight sm:text-3xl"
          id="search-title"
        >
          Search
        </h1>
        <p className="mt-2 text-muted-foreground text-sm">
          Look through the titles and descriptions of everything your feeds have
          collected.
        </p>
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
            Search your feeds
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
            placeholder="Search titles and descriptions…"
            ref={inputRef}
            spellCheck={false}
            type="search"
            value={draft}
          />
          {draft ? (
            <button
              aria-label="Clear search"
              className="absolute top-1/2 right-2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => {
                setDraft("");
                inputRef.current?.focus();
              }}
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

      <div className="mt-4">
        <SearchFilterBar
          activeFilters={activeFilters}
          filters={search}
          navigation={navigation.data}
          onChange={updateFilters}
          onClearAll={clearFilters}
        />
      </div>

      <div aria-live="polite" className="sr-only" role="status">
        {isSearching
          ? "Searching…"
          : hasQuery && resultsQuery.isSuccess
            ? `${totalCount} ${totalCount === 1 ? "result" : "results"} for ${committedQuery}`
            : ""}
      </div>
      <div aria-live="polite" className="sr-only" role="status">
        {actionMessage}
      </div>

      {hasQuery && !isSearching && !resultsQuery.isError && items.length > 0 ? (
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-b pb-3">
          <p className="text-muted-foreground text-sm tabular-nums">
            {truncated ? "More than " : ""}
            {totalCount} {totalCount === 1 ? "result" : "results"} for{" "}
            <span className="font-medium text-foreground">
              “{committedQuery}”
            </span>
          </p>
          <fieldset className="min-w-0">
            <legend className="sr-only">Order results</legend>
            <div className="inline-flex rounded-md border bg-background p-0.5">
              {SORT_OPTIONS.map((option) => (
                <label
                  className="relative inline-flex min-h-11 cursor-pointer items-center rounded-sm px-3 font-medium text-muted-foreground text-sm transition-colors hover:text-foreground has-[:checked]:bg-accent has-[:checked]:text-accent-foreground has-[:focus-visible]:outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-1 has-[:focus-visible]:ring-offset-background"
                  key={option.value}
                >
                  <input
                    checked={(search.sort ?? "relevance") === option.value}
                    className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-sm opacity-0"
                    name="search-sort"
                    onChange={() => updateFilters({ sort: option.value })}
                    type="radio"
                    value={option.value}
                  />
                  <span className="pointer-events-none">{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      ) : null}

      {isSearching ? <SearchSkeleton /> : null}

      {!hasQuery ? (
        <EmptyState
          className="mt-8"
          description={
            <>
              Feedline looks through every title and description it has stored
              for you. Press{" "}
              <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[0.6875rem] text-foreground">
                /
              </kbd>{" "}
              from anywhere to come back here.
            </>
          }
          icon={Search}
          title="Start typing to search"
        />
      ) : null}

      {hasQuery && resultsQuery.isError ? (
        <EmptyState
          actions={
            <button
              className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
              onClick={() => resultsQuery.refetch()}
              type="button"
            >
              Try again
            </button>
          }
          className="mt-8"
          description="Your feeds could not be reached, so the index could not be queried. Your subscriptions are unaffected."
          icon={SearchX}
          title="The search could not run"
        />
      ) : null}

      {hasQuery &&
      !isSearching &&
      !resultsQuery.isError &&
      items.length === 0 ? (
        <EmptyState
          actions={
            activeFilters.length > 0 ? (
              <button
                className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
                onClick={clearFilters}
                type="button"
              >
                Search without filters
              </button>
            ) : (
              <Link
                className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
                to="/feeds"
              >
                Add another feed
              </Link>
            )
          }
          className="mt-8"
          description={
            activeFilters.length > 0 ? (
              <>
                Check the spelling, or try fewer and more general words. You are
                also filtering by{" "}
                {activeFilters.map((filter) => filter.label).join(", ")}.
              </>
            ) : (
              <>
                Check the spelling, or try fewer and more general words. Nothing
                in your feeds mentions it yet.
              </>
            )
          }
          icon={SearchX}
          title={`No results for “${committedQuery}”`}
        />
      ) : null}

      {items.length > 0 ? (
        <ul
          aria-label={`Search results for ${committedQuery}`}
          className="divide-y divide-border border-b"
        >
          {items.map((item, index) => (
            <FeedItemRow
              destination={{}}
              highlight={{
                titleHighlight: item.titleHighlight,
                summaryHighlight: item.summaryHighlight,
              }}
              iconFailed={failedIcons.has(item.id)}
              index={index}
              item={{ ...item, summary: null }}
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
              variant="standard"
            />
          ))}
        </ul>
      ) : null}

      {resultsQuery.isFetchNextPageError ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-3 text-sm"
          role="alert"
        >
          <span>Unable to load more results. Try again.</span>
          <button
            className="min-h-11 rounded-md border px-3 font-medium hover:bg-muted"
            onClick={() => resultsQuery.fetchNextPage()}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : null}

      {items.length > 0 && resultsQuery.hasNextPage ? (
        <div className="mt-8 flex justify-center">
          <button
            aria-busy={isAppending}
            className="inline-flex min-h-11 min-w-36 items-center justify-center gap-2 rounded-md border px-4 font-medium text-sm hover:bg-muted disabled:cursor-wait disabled:opacity-60"
            disabled={isAppending}
            onClick={() => resultsQuery.fetchNextPage()}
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

      {items.length > 0 && !resultsQuery.hasNextPage && truncated ? (
        <p className="mt-8 text-center text-muted-foreground text-sm">
          That is as far as this search goes. Narrow it with a filter or a more
          specific word to reach older matches.
        </p>
      ) : null}
    </section>
  );
}

function SearchSkeleton() {
  return (
    <ul aria-label="Searching" className="mt-8 divide-y divide-border border-y">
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
