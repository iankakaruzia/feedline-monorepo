import type { RefreshFeedOutcome } from "@feedline-monorepo/api/refresh";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { queryClient, trpc } from "@/utils/trpc";
import type { FeedItemDestination } from "./feed-items";
import { chunkEntries } from "./feed-selection";
import {
  REFRESH_CHUNK_SIZE,
  type RefreshProgress,
  refreshSummaryMessage,
} from "./refresh-status";

const REFRESHED_QUERY_KEYS = [
  trpc.ingestion.items.pathKey(),
  trpc.ingestion.navigation.queryKey(),
  trpc.ingestion.subscriptions.queryKey(),
  trpc.ingestion.health.queryKey(),
  trpc.ingestion.refreshStatus.pathKey(),
];

/**
 * Sends feeds to the server four at a time and accumulates the answers, so the
 * progress bar counts real work and each request stays short. A whole chunk
 * failing is a transport problem, not a verdict on those feeds, but the reader
 * still needs to be told they were not checked.
 */
export function useFeedRefreshRunner() {
  const [progress, setProgress] = useState<RefreshProgress | null>(null);
  const running = useRef(false);
  const refreshChunk = useMutation(trpc.ingestion.refresh.mutationOptions());

  const run = useCallback(
    async (feedIds: string[]): Promise<RefreshFeedOutcome[]> => {
      if (feedIds.length === 0 || running.current) return [];
      running.current = true;
      setProgress({ completed: 0, total: feedIds.length });
      const outcomes: RefreshFeedOutcome[] = [];
      try {
        for (const chunk of chunkEntries(feedIds, REFRESH_CHUNK_SIZE)) {
          try {
            const result = await refreshChunk.mutateAsync({ feedIds: chunk });
            outcomes.push(...result.results);
          } catch {
            for (const feedId of chunk) {
              outcomes.push({
                feedId,
                outcome: "failed",
                errorCategory: "network",
                permanent: false,
              });
            }
          }
          setProgress({ completed: outcomes.length, total: feedIds.length });
        }
      } finally {
        running.current = false;
        setProgress(null);
      }
      for (const queryKey of REFRESHED_QUERY_KEYS) {
        void queryClient.invalidateQueries({ queryKey });
      }
      return outcomes;
    },
    [refreshChunk],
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
