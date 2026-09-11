import { onlineManager, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { useFeedHealth } from "@/components/feed-health-provider";
import { queryClient, trpc, trpcClient } from "@/utils/trpc";
import { coalesce } from "./coalesce";
import type { FeedItemDestination } from "./feed-items";
import { runPool } from "./refresh-pool";
import {
  REFRESH_CONCURRENCY,
  type RefreshOutcome,
  type RefreshProgress,
  refreshSummaryMessage,
} from "./refresh-status";

/**
 * How long the browser waits on one feed. The server gives up on a publisher
 * after ten seconds; the rest is room for a Render Free instance waking up.
 */
const REFRESH_REQUEST_TIMEOUT_MS = 45_000;

const REFRESHED_QUERY_KEYS = [
  trpc.ingestion.items.pathKey(),
  trpc.ingestion.navigation.queryKey(),
  trpc.ingestion.subscriptions.queryKey(),
  trpc.ingestion.health.queryKey(),
  trpc.ingestion.refreshStatus.pathKey(),
];

/** Articles from a feed that has finished land while slower ones still run. */
const landArticles = coalesce(() =>
  Promise.all([
    queryClient.invalidateQueries({
      queryKey: trpc.ingestion.items.pathKey(),
    }),
    queryClient.invalidateQueries({
      queryKey: trpc.ingestion.navigation.queryKey(),
    }),
  ]),
);

/**
 * Asks about one feed. A request that never gets an answer is a verdict on
 * the connection, not on the feed, so it comes back as `not_checked` rather
 * than as a failure the reader would pin on the publisher.
 */
async function refreshFeed(feedId: string): Promise<RefreshOutcome> {
  const signal = AbortSignal.timeout(REFRESH_REQUEST_TIMEOUT_MS);
  try {
    const { results } = await trpcClient.ingestion.refresh.mutate(
      { feedIds: [feedId] },
      { signal },
    );
    return results[0] ?? { feedId, outcome: "in_progress" };
  } catch {
    const reason = !onlineManager.isOnline()
      ? "offline"
      : signal.aborted
        ? "timed_out"
        : "unreachable";
    return { feedId, outcome: "not_checked", reason };
  }
}

/**
 * Keeps four single-feed requests in flight, starting the next as each one
 * returns, so a feed that takes its full timeout holds one slot and never the
 * feeds queued behind it. Going offline stops the run rather than failing it:
 * the feeds it never reached are reported as not checked.
 */
export function useFeedRefreshRunner() {
  const [progress, setProgress] = useState<RefreshProgress | null>(null);
  const running = useRef(false);
  const { acknowledge } = useFeedHealth();

  const run = useCallback(
    async (feedIds: string[]): Promise<RefreshOutcome[]> => {
      if (feedIds.length === 0 || running.current) return [];
      running.current = true;
      // Whatever these feeds do next is this refresh's to announce.
      acknowledge(feedIds);
      setProgress({ completed: 0, total: feedIds.length });
      let outcomes: RefreshOutcome[] = [];
      try {
        const { results, skipped } = await runPool(feedIds, {
          concurrency: REFRESH_CONCURRENCY,
          shouldContinue: () => onlineManager.isOnline(),
          worker: refreshFeed,
          onResult: (outcome) => {
            setProgress((current) =>
              current
                ? { ...current, completed: current.completed + 1 }
                : current,
            );
            if (outcome.outcome === "updated") void landArticles();
          },
        });
        outcomes = [
          ...results,
          ...skipped.map(
            (feedId): RefreshOutcome => ({
              feedId,
              outcome: "not_checked",
              reason: "offline",
            }),
          ),
        ];
      } finally {
        running.current = false;
        setProgress(null);
      }
      acknowledge(feedIds);
      for (const queryKey of REFRESHED_QUERY_KEYS) {
        void queryClient.invalidateQueries({ queryKey });
      }
      return outcomes;
    },
    [acknowledge],
  );

  return { run, progress, isRefreshing: progress !== null };
}

/**
 * Freshness for one reading scope: when its feeds were last reached, what has
 * arrived since the list was loaded, and the refresh the header offers.
 *
 * The poll runs at the cadence the reader chose, and not at all on manual only
 * — a hidden faster cadence would make "Every hour" untrue.
 */
export function useScopedRefresh(destination: FeedItemDestination) {
  const { run, progress } = useFeedRefreshRunner();
  const [announcement, setAnnouncement] = useState("");
  // Null means "start counting from now"; the server answers with the marker
  // to echo back. It is never generated here, because arrivals are compared
  // against a server clock and a browser running slow would count the same
  // articles forever.
  const [since, setSince] = useState<string | null>(null);
  const [resetAt, setResetAt] = useState(() => Date.now());

  const startCountingFromNow = useCallback(() => {
    setSince(null);
    setResetAt(Date.now());
  }, []);

  // Switching category re-renders this list rather than remounting it, so the
  // marker has to move with the scope. Left alone, opening a category would
  // offer to show articles that are already in the list it just loaded.
  const scopeKey = `${destination.categoryId ?? ""}:${destination.feedId ?? ""}:${destination.uncategorized ?? ""}`;
  const [scope, setScope] = useState(scopeKey);
  if (scope !== scopeKey) {
    setScope(scopeKey);
    startCountingFromNow();
  }

  const preferences = useQuery(trpc.preferences.get.queryOptions());
  const refreshInterval = preferences.data?.refreshInterval ?? 0;

  const status = useQuery({
    ...trpc.ingestion.refreshStatus.queryOptions({
      ...destination,
      ...(since ? { since } : {}),
    }),
    refetchInterval: refreshInterval > 0 ? refreshInterval * 1000 : false,
    refetchIntervalInBackground: false,
  });

  // Resetting returns to the no-marker query, which still holds the answer it
  // cached on arrival. Adopting that would restore a marker older than the
  // refresh that just cleared it, and the articles it brought in would appear
  // as a banner. Both of these are the browser's own clock, so comparing them
  // is safe in a way comparing either to a server time would not be.
  const asOf = status.data?.asOf ?? null;
  useEffect(() => {
    if (since === null && asOf && status.dataUpdatedAt >= resetAt) {
      setSince(asOf);
    }
  }, [asOf, since, status.dataUpdatedAt, resetAt]);

  const feedIds = status.data?.feedIds ?? [];
  const newItemCount = status.data?.newItemCount ?? 0;

  const refresh = useCallback(async () => {
    const outcomes = await run(feedIds);
    if (outcomes.length === 0) return;
    // A refresh the reader pressed puts its articles straight into the list;
    // they are already looking at the answer, so the banner would be a second
    // notification for one action.
    startCountingFromNow();
    setAnnouncement(refreshSummaryMessage(outcomes));
  }, [feedIds, run, startCountingFromNow]);

  const showNewItems = useCallback(() => {
    // The marker those items were counted against, so they are seen exactly
    // once and nothing that arrived mid-request is skipped.
    setSince(asOf);
    void queryClient.invalidateQueries({
      queryKey: trpc.ingestion.items.pathKey(),
    });
  }, [asOf]);

  return {
    announcement,
    feedCount: feedIds.length,
    lastUpdatedAt: status.data?.lastUpdatedAt ?? null,
    newItemCount,
    progress,
    refresh,
    showNewItems,
  };
}
