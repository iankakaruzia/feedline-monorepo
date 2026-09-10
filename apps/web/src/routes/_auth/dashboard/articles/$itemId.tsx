import { Skeleton } from "@feedline-monorepo/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArticleReader } from "@/components/article-reader";
import { useBookmarkMutation } from "@/lib/use-bookmark-mutation";
import { useShortcutSurface } from "@/lib/use-item-shortcuts";
import { useResolvedLayout } from "@/lib/use-layout-preference";
import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/dashboard/articles/$itemId")({
  component: ArticleRoute,
});

function ArticleRoute() {
  const { itemId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const layout = useResolvedLayout();
  const itemQuery = useQuery(
    trpc.ingestion.item.queryOptions({ itemId }, { retry: false }),
  );
  const navigationQuery = useQuery(
    trpc.ingestion.itemNavigation.queryOptions(
      {
        itemId,
        categoryId: search.category,
        feedId: search.feed,
        uncategorized: search.uncategorized,
      },
      { enabled: itemQuery.isSuccess, retry: false },
    ),
  );
  const [actionMessage, setActionMessage] = useState("");
  const bookmark = useBookmarkMutation({ onAnnounce: setActionMessage });

  const article = itemQuery.data;
  const isBookmarked = article?.isBookmarked ?? false;

  // The reader answers to the same keys as the list, over the one article it is
  // showing. In split view it does not: the list is right there beside it, and
  // `j` there means the next row, so the reader leaves those keys to the pane
  // that has rows and keeps only `s`.
  const siblings = navigationQuery.data;
  const goTo = (sibling: { id: string } | null | undefined) => {
    if (!sibling) return;
    void navigate({
      to: "/dashboard/articles/$itemId",
      params: { itemId: sibling.id },
      search,
    });
  };

  useShortcutSurface(
    {
      next: layout.isSplit ? undefined : () => goTo(siblings?.next),
      previous: layout.isSplit ? undefined : () => goTo(siblings?.previous),
      toggleBookmark: article
        ? () => bookmark.toggle(article.id, !isBookmarked)
        : undefined,
    },
    Boolean(article),
  );

  return (
    <div className="mx-auto w-full max-w-(--content-max-width) px-4 py-6 sm:px-6 sm:py-8">
      {layout.isSplit ? null : (
        <Link
          className="inline-flex min-h-11 items-center font-medium text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground"
          to="/dashboard"
          search={search}
        >
          Back to items
        </Link>
      )}

      <p className="sr-only" aria-live="polite" role="status">
        {itemQuery.isPending ? "Loading article…" : actionMessage}
      </p>

      {itemQuery.isPending ? <ArticleSkeleton /> : null}

      {itemQuery.isError ? (
        <section
          className="mt-8 rounded-lg border border-dashed p-6"
          aria-labelledby="article-error-title"
          role="alert"
        >
          <h1 id="article-error-title" className="font-semibold text-xl">
            Article unavailable
          </h1>
          <p className="mt-2 text-muted-foreground text-sm">
            This article could not be loaded. It may have been removed or is no
            longer in one of your feeds.
          </p>
          <Link
            className="mt-4 inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
            to="/dashboard"
            search={search}
          >
            Return to items
          </Link>
          <button
            className="mt-4 ml-3 inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
            type="button"
            onClick={() => itemQuery.refetch()}
          >
            Try again
          </button>
        </section>
      ) : null}

      {article ? (
        <ArticleReader
          item={article}
          navigation={navigationQuery.data}
          navigationError={navigationQuery.isError}
          onBookmarkChange={(next) => bookmark.toggle(article.id, next)}
          onRetryNavigation={() => void navigationQuery.refetch()}
          search={search}
        />
      ) : null}
    </div>
  );
}

function ArticleSkeleton() {
  return (
    <section
      className="mt-8 animate-pulse space-y-6 motion-reduce:animate-none"
      aria-busy="true"
      aria-label="Loading article"
    >
      <div className="space-y-4 border-b pb-8">
        <Skeleton className="h-4 w-32 motion-reduce:animate-none" />
        <Skeleton className="h-10 w-full max-w-2xl motion-reduce:animate-none" />
        <Skeleton className="h-4 w-56 motion-reduce:animate-none" />
      </div>
      <Skeleton className="h-11 w-44 motion-reduce:animate-none" />
      <div className="space-y-4">
        <Skeleton className="h-5 w-full motion-reduce:animate-none" />
        <Skeleton className="h-5 w-11/12 motion-reduce:animate-none" />
        <Skeleton className="h-5 w-4/5 motion-reduce:animate-none" />
        <Skeleton className="h-48 w-full motion-reduce:animate-none" />
      </div>
    </section>
  );
}
