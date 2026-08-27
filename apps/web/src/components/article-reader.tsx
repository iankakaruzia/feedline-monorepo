import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import type { inferRouterOutputs } from "@trpc/server";
import { ArrowUpRight, Globe2 } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  getArticleBody,
  getArticleDate,
  getArticleSource,
  getArticleTitle,
  setArticleImagesLazy,
} from "@/lib/article-reader";

type Article = inferRouterOutputs<AppRouter>["ingestion"]["item"];

export function ArticleReader({ item }: { item: Article }) {
  const title = getArticleTitle(item.title);
  const source = getArticleSource(item.sourceTitle);
  const date = getArticleDate(item.publishedAt, item.receivedAt);
  const body = getArticleBody(item.contentHtml, item.itemUrl ?? item.sourceUrl);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (contentRef.current) setArticleImagesLazy(contentRef.current);
  }, []);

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
        <h1 className="mt-5 font-semibold text-3xl tracking-tight sm:text-4xl">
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

      {item.itemUrl ? (
        <a
          className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-md border px-4 font-medium text-sm hover:bg-muted"
          href={item.itemUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Read original article
          <ArrowUpRight aria-hidden="true" size={16} />
        </a>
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
    </article>
  );
}
