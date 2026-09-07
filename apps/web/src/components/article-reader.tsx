import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { ArrowUpRight, Globe2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { BookmarkButton } from "@/components/feed-item-row";
import {
  getArticleBody,
  getArticleDate,
  getArticleSource,
  getArticleTitle,
  setArticleImagesLazy,
} from "@/lib/article-reader";

type Article = inferRouterOutputs<AppRouter>["ingestion"]["item"];
type ArticleSearch = { category?: string; feed?: string };

export function ArticleReader({
  item,
  navigation,
  navigationError,
  onBookmarkChange,
  onRetryNavigation,
  search,
}: {
  item: Article;
  navigation:
    | {
        previous: { id: string } | null;
        next: { id: string } | null;
      }
    | undefined;
  navigationError: boolean;
  onBookmarkChange: (isBookmarked: boolean) => void;
  onRetryNavigation: () => void;
  search: ArticleSearch;
}) {
  const title = getArticleTitle(item.title);
  const source = getArticleSource(item.sourceTitle);
  const date = getArticleDate(item.publishedAt, item.receivedAt);
  const body = getArticleBody(item.contentHtml, item.itemUrl ?? item.sourceUrl);
  const contentRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (contentRef.current) setArticleImagesLazy(contentRef.current);
  }, []);

  useLayoutEffect(() => {
    if (!item.id) return;
    headingRef.current?.focus();
  }, [item.id]);

  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="border-b pb-8">
        <div className="flex items-center gap-2 font-medium text-primary text-xs uppercase tracking-[0.12em]">
          {item.iconUrl ? (
            <img
              className="size-5 rounded object-contain"
              src={item.iconUrl}
              alt=""
              width="20"
              height="20"
            />
          ) : (
            <Globe2 aria-hidden="true" size={20} />
          )}
          <span>{source}</span>
        </div>
        <h1
          ref={headingRef}
          className="mt-5 scroll-mt-6 break-words font-semibold text-3xl tracking-tight focus-visible:outline-none sm:text-4xl"
          tabIndex={-1}
        >
          {title}
        </h1>
        <dl className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-muted-foreground text-sm">
          <div>
            <dt className="sr-only">Publication date</dt>
            <dd>
              {!item.publishedAt ? "Publication date not available" : null}
              <time
                dateTime={new Date(
                  item.publishedAt ?? item.receivedAt,
                ).toISOString()}
                title={date.full}
                className={!item.publishedAt ? "sr-only" : undefined}
              >
                {date.relative}
              </time>
            </dd>
          </div>
          <div>
            <dt className="sr-only">Author</dt>
            <dd>
              {item.author ? `By ${item.author}` : "Author not available"}
            </dd>
          </div>
        </dl>
      </header>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {item.itemUrl ? (
          <a
            className="inline-flex min-h-11 items-center gap-2 rounded-md border px-4 font-medium text-sm hover:bg-muted"
            href={item.itemUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Read original article
            <ArrowUpRight aria-hidden="true" size={16} />
          </a>
        ) : null}
        <span className="inline-flex items-center gap-2">
          <BookmarkButton
            className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-4 font-medium text-sm hover:bg-muted ${
              item.isBookmarked ? "border-primary text-primary" : ""
            }`}
            isBookmarked={item.isBookmarked}
            onChange={onBookmarkChange}
            showLabel
            title={item.title}
          />
          {/* A sighted-reader hint; the button carries its own accessible name. */}
          <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground sm:block">
            s
          </kbd>
        </span>
      </div>

      {!navigationError ? (
        <ArticleNavigation
          navigation={navigation}
          navigationError={false}
          onRetryNavigation={onRetryNavigation}
          search={search}
        />
      ) : null}

      {body.html ? (
        <div
          className="article-content"
          ref={contentRef}
          dangerouslySetInnerHTML={{ __html: body.html }}
        />
      ) : (
        <p className="mt-8 rounded-lg border border-dashed p-6 text-muted-foreground leading-relaxed">
          {body.fallback}
        </p>
      )}

      <ArticleNavigation
        navigation={navigation}
        navigationError={navigationError}
        onRetryNavigation={onRetryNavigation}
        search={search}
      />
    </article>
  );
}

function ArticleNavigation({
  navigation,
  navigationError,
  onRetryNavigation,
  search,
}: {
  navigation:
    | {
        previous: { id: string } | null;
        next: { id: string } | null;
      }
    | undefined;
  navigationError: boolean;
  onRetryNavigation: () => void;
  search: ArticleSearch;
}) {
  if (navigationError) {
    return (
      <section
        className="mt-8 flex flex-wrap items-center gap-3 border-y py-4 text-sm"
        aria-label="Article navigation unavailable"
        role="alert"
      >
        <span>Article navigation is unavailable right now.</span>
        <button
          className="inline-flex min-h-11 items-center rounded-md border px-3 font-medium hover:bg-muted"
          type="button"
          onClick={onRetryNavigation}
        >
          Try again
        </button>
      </section>
    );
  }

  if (!navigation) return null;

  return (
    <nav
      className="mt-8 flex flex-wrap items-center justify-between gap-3 border-y py-4"
      aria-label="Article navigation"
    >
      {navigation.previous ? (
        <Link
          className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
          to="/dashboard/articles/$itemId"
          params={{ itemId: navigation.previous.id }}
          search={search}
        >
          Newer article
        </Link>
      ) : (
        <span className="min-h-11 px-4 py-3 text-muted-foreground text-sm">
          Newest article
        </span>
      )}
      {navigation.next ? (
        <Link
          className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
          to="/dashboard/articles/$itemId"
          params={{ itemId: navigation.next.id }}
          search={search}
        >
          Older article
        </Link>
      ) : (
        <span className="min-h-11 px-4 py-3 text-muted-foreground text-sm">
          Oldest article
        </span>
      )}
    </nav>
  );
}
