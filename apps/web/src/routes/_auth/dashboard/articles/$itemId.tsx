import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArticleReader } from "@/components/article-reader";
import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/dashboard/articles/$itemId")({
  component: ArticleRoute,
});

function ArticleRoute() {
  const { itemId } = Route.useParams();
  const itemQuery = useQuery(
    trpc.ingestion.item.queryOptions({ itemId }, { retry: false }),
  );

  return (
    <main className="article-page mx-auto w-full max-w-(--content-max-width) px-4 py-6 sm:px-6 sm:py-8">
      <Link
        className="inline-flex min-h-11 items-center font-medium text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground"
        to="/dashboard"
      >
        Back to items
      </Link>

      <p className="sr-only" aria-live="polite" role="status">
        {itemQuery.isPending ? "Loading article…" : ""}
      </p>

      {itemQuery.isPending ? (
        <div className="mt-8 rounded-lg border border-dashed p-6 text-muted-foreground">
          Loading article…
        </div>
      ) : null}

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
          >
            Return to items
          </Link>
        </section>
      ) : null}

      {itemQuery.data ? <ArticleReader item={itemQuery.data} /> : null}
    </main>
  );
}
