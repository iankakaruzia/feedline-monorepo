import type { DigestWindowReason } from "@feedline-monorepo/api/digest";
import { Skeleton } from "@feedline-monorepo/ui/components/skeleton";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Rss, Sparkles, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { DigestSection } from "@/components/digest-section";
import { EmptyState } from "@/components/empty-state";
import { ROW_INTRINSIC_SIZE } from "@/components/feed-item-row";
import { useGuestConversion } from "@/components/guest-conversion-provider";
import {
  describeDigestVolume,
  describeDigestWindow,
  getDigestEmptyState,
  setDigestItemState,
} from "@/lib/digest";
import { recordIndividualReadSuccessIntent } from "@/lib/read-state";
import { useBookmarkMutation } from "@/lib/use-bookmark-mutation";
import { useItemShortcuts } from "@/lib/use-item-shortcuts";
import { useLayoutPreference } from "@/lib/use-layout-preference";
import { queryClient, trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/digest")({
  component: DigestRoute,
});

function DigestRoute() {
  const { recordArticleRead } = useGuestConversion();
  const layout = useLayoutPreference();
  const [failedIcons, setFailedIcons] = useState<Set<string>>(() => new Set());
  const [actionMessage, setActionMessage] = useState("");

  // The digest describes one visit, so it is fetched once and left alone.
  // Refetching would move the window's end forward and reshuffle the page under
  // someone who is halfway down it.
  const digestOptions = trpc.digest.get.queryOptions(undefined, {
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  const digestQuery = useQuery(digestOptions);

  const bookmark = useBookmarkMutation({ onAnnounce: setActionMessage });

  useItemShortcuts();

  const setReadStateMutation = useMutation({
    ...trpc.ingestion.setItemReadState.mutationOptions(),
    scope: { id: "feedline-read-state" },
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: digestOptions.queryKey });
      const previous = queryClient.getQueryData(digestOptions.queryKey);
      if (previous) {
        queryClient.setQueryData(
          digestOptions.queryKey,
          setDigestItemState(previous, input.itemId, { isRead: input.isRead }),
        );
      }
      return { previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(digestOptions.queryKey, context.previous);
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

  const digest = digestQuery.data;
  const isLoading = digestQuery.isPending || layout.isPending;
  const windowCopy = digest
    ? describeDigestWindow(digest.window.reason, digest.window.start)
    : null;
  const highlightCount =
    digest?.sections.reduce(
      (total, section) => total + section.items.length,
      0,
    ) ?? 0;

  return (
    <section
      aria-labelledby="digest-title"
      className="mx-auto w-full max-w-(--feed-max-width) px-4 py-8 sm:px-6 lg:px-8"
    >
      <header className="mb-8">
        <p className="mb-2 font-medium text-primary text-xs uppercase tracking-[0.16em]">
          Since your last visit
        </p>
        <h1
          className="font-semibold text-2xl tracking-tight sm:text-3xl"
          id="digest-title"
        >
          Digest
        </h1>

        {windowCopy ? (
          <p className="mt-2 text-muted-foreground text-sm">
            {windowCopy.lead}
            {digest?.window.reason === "previous-visit" ? (
              <>
                {", "}
                <time
                  className="tabular-nums"
                  dateTime={new Date(digest.window.start).toISOString()}
                  title={windowCopy.startedAt.full}
                >
                  <span className="sr-only">{windowCopy.startedAt.full}</span>
                  <span aria-hidden="true">
                    {windowCopy.startedAt.relative}
                  </span>
                </time>
                .
              </>
            ) : null}
          </p>
        ) : null}

        {windowCopy?.note ? (
          <p className="mt-1 text-muted-foreground text-sm">
            {windowCopy.note}
          </p>
        ) : null}

        {digest && highlightCount > 0 ? (
          <>
            <p className="mt-4 font-medium text-sm tabular-nums">
              {describeDigestVolume({
                highlightCount,
                newItemCount: digest.newItemCount,
                categoryCount: digest.categoryCount,
              })}
            </p>
            <details className="mt-2 text-muted-foreground text-sm">
              <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md font-medium text-foreground underline underline-offset-4 marker:content-none">
                Why these {highlightCount}?
              </summary>
              <p className="mt-1 max-w-prose">
                Every category with something new gets an equal share of the
                digest. A quiet category leaves what it cannot use to the busier
                ones, and no single source contributes more than two articles,
                so one prolific site cannot become the whole of its section.
                Within a section the newest come first. Nothing is ranked or
                scored.
              </p>
            </details>
          </>
        ) : null}
      </header>

      <div aria-live="polite" className="sr-only" role="status">
        {isLoading ? "Loading your digest…" : ""}
      </div>
      <div aria-live="polite" className="sr-only" role="status">
        {actionMessage}
      </div>

      {isLoading ? <DigestSkeleton /> : null}

      {!isLoading && digestQuery.isError ? (
        <EmptyState
          actions={
            <button
              className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
              onClick={() => digestQuery.refetch()}
              type="button"
            >
              Try again
            </button>
          }
          description="Your digest could not be built. Nothing has been marked read — try again to reconnect."
          icon={TriangleAlert}
          title="The digest is unavailable"
        />
      ) : null}

      {digest && windowCopy && highlightCount === 0 ? (
        <DigestEmpty
          hasSubscriptions={digest.hasSubscriptions}
          reason={digest.window.reason}
          startedAt={windowCopy.startedAt.relative}
        />
      ) : null}

      {digest && highlightCount > 0 ? (
        <div className="grid gap-10">
          {digest.sections.map((section) => (
            <DigestSection
              failedIcons={failedIcons}
              key={section.categoryId ?? "uncategorized"}
              onBookmarkChange={bookmark.toggle}
              onIconError={(itemId) =>
                setFailedIcons((current) => new Set(current).add(itemId))
              }
              onReadStateChange={(itemId, isRead) =>
                setReadStateMutation.mutate({ itemId, isRead })
              }
              section={section}
              variant={layout.rowVariant}
            />
          ))}

          <p className="text-center text-muted-foreground text-sm">
            That is the digest. Opening an article marks it read; everything
            else stays unread until you get to it.
          </p>
        </div>
      ) : null}
    </section>
  );
}

function DigestEmpty({
  hasSubscriptions,
  reason,
  startedAt,
}: {
  hasSubscriptions: boolean;
  reason: DigestWindowReason;
  startedAt: string;
}) {
  const empty = getDigestEmptyState({ hasSubscriptions, reason, startedAt });

  return (
    <EmptyState
      actions={
        empty.action === "follow-feeds" ? (
          <Link
            className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90"
            to="/welcome"
          >
            Follow some sites
          </Link>
        ) : (
          <Link
            className="inline-flex min-h-11 items-center rounded-md border px-4 font-medium text-sm hover:bg-muted"
            search={{}}
            to="/dashboard"
          >
            Browse all items
          </Link>
        )
      }
      description={empty.description}
      icon={empty.action === "follow-feeds" ? Rss : Sparkles}
      title={empty.title}
    />
  );
}

function DigestSkeleton() {
  return (
    // The live region above already says the digest is loading, so these
    // placeholder shapes stay out of the accessibility tree rather than
    // reading out as empty lists.
    <div aria-hidden="true" className="grid gap-10">
      {Array.from({ length: 2 }, (_, sectionIndex) => (
        <div key={sectionIndex}>
          <div className="flex items-baseline justify-between gap-4">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-4 w-28" />
          </div>
          <ul className="mt-3 divide-y divide-border border-y">
            {Array.from({ length: 3 }, (_, rowIndex) => (
              <li
                className="grid grid-cols-[0.5rem_1.75rem_minmax(0,1fr)] gap-3 py-5 sm:grid-cols-[0.5rem_7rem_minmax(0,1fr)_auto] sm:gap-5"
                key={rowIndex}
                style={{ containIntrinsicSize: ROW_INTRINSIC_SIZE.standard }}
              >
                <Skeleton className="size-2 rounded-full" />
                <Skeleton className="size-5 rounded" />
                <div className="space-y-3">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-5 w-4/5" />
                  <Skeleton className="h-4 w-full" />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
