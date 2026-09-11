import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Hourglass } from "lucide-react";

import {
  FailureKind,
  feedFailure,
  formatFetchTime,
} from "@/components/feed-health-badge";
import { FeedRefreshButton } from "@/components/feed-refresh-button";
import { trpc } from "@/utils/trpc";

/**
 * Above a single feed's articles: why the feed is not updating, how old what is
 * on screen is, and what happens next. It is not a live region — a change of
 * state is announced once, app-wide, by the health provider.
 *
 * It reads the subscription row the `/feeds` page already caches, and renders
 * nothing until that row is there rather than a placeholder that would move.
 */
export function FeedHealthNotice({
  feedId,
  onRefreshResult,
}: {
  feedId: string;
  onRefreshResult: (message: string) => void;
}) {
  const subscriptions = useQuery(trpc.ingestion.subscriptions.queryOptions());
  const feed = subscriptions.data?.find((row) => row.feedId === feedId);
  if (!feed || feed.health === "active") return null;

  const title = feed.customTitle ?? feed.title;
  const lastSuccess = feed.lastSuccessfulFetchAt
    ? formatFetchTime(feed.lastSuccessfulFetchAt)
    : null;
  // The list header already has "Refresh {title}"; this one is named for what
  // it offers here, so the page does not carry one name for one action twice.
  const refreshButton =
    feed.health === "error" ? (
      <FeedRefreshButton
        accessibleLabel={`Try ${title} again`}
        feedId={feed.feedId}
        label="Try again"
        onResult={(message) => onRefreshResult(message)}
        title={title}
      />
    ) : (
      <FeedRefreshButton
        accessibleLabel={`Check ${title} now`}
        feedId={feed.feedId}
        label="Check now"
        onResult={(message) => onRefreshResult(message)}
        title={title}
      />
    );

  if (feed.health === "stale") {
    return (
      <aside
        aria-label={`${title} status`}
        className="mb-4 flex flex-wrap items-start gap-x-3 rounded-md border bg-muted/40 p-3 text-sm"
      >
        <Hourglass
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-warning"
          size={16}
        />
        <p className="min-w-0 flex-1">
          {lastSuccess
            ? `No new articles since ${lastSuccess}.`
            : "No articles have arrived from this feed yet."}{" "}
          <span className="text-muted-foreground">
            It may just publish rarely.
          </span>
        </p>
        {refreshButton}
      </aside>
    );
  }

  const failure = feedFailure(feed);
  return (
    <aside
      aria-label={`${title} status`}
      className="mb-4 flex flex-wrap items-start gap-x-3 rounded-md border border-error/30 bg-error/5 p-3 text-sm"
    >
      <AlertCircle
        aria-hidden="true"
        className="mt-0.5 shrink-0 text-error"
        size={16}
      />
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
          Couldn't refresh this feed: {failure.label}{" "}
          <span className="text-xs">
            <FailureKind kind={failure.kind} />
          </span>
        </p>
        <p className="text-muted-foreground">
          {failure.detail}{" "}
          {lastSuccess
            ? `The articles below are from the last successful check, ${lastSuccess}.`
            : "Feedline hasn't fetched it successfully yet."}{" "}
          {failure.next}
        </p>
      </div>
      {refreshButton}
    </aside>
  );
}
