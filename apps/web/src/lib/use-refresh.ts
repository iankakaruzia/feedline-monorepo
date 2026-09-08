import type { RefreshFeedOutcome } from "@feedline-monorepo/api/refresh";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import { queryClient, trpc } from "@/utils/trpc";
import type { FeedItemDestination } from "./feed-items";
import { chunkEntries } from "./feed-selection";
import {
  REFRESH_CHUNK_SIZE,
  type RefreshProgress,
  refreshSummaryMessage,
} from "./refresh-status";

const REFRESHED_QUERY_KEYS = () => [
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
      for (const queryKey of REFRESHED_QUERY_KEYS()) {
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
  const { run, progress, isRefreshing } = useFeedRefreshRunner();
  const [announcement, setAnnouncement] = useState("");
  const [since, setSince] = useState(() => new Date().toISOString());

  // Switching category re-renders this list rather than remounting it, so the
  // marker has to move with the scope. Left alone, opening a category would
  // offer to show articles that are already in the list it just loaded.
  const scopeKey = `${destination.categoryId ?? ""}:${destination.feedId ?? ""}`;
  const [scope, setScope] = useState(scopeKey);
  if (scope !== scopeKey) {
    setScope(scopeKey);
    setSince(new Date().toISOString());
  }

  const preferences = useQuery(trpc.preferences.get.queryOptions());
  const refreshInterval = preferences.data?.refreshInterval ?? 0;

  const status = useQuery({
    ...trpc.ingestion.refreshStatus.queryOptions({ ...destination, since }),
    refetchInterval: refreshInterval > 0 ? refreshInterval * 1000 : false,
    refetchIntervalInBackground: false,
  });

  const feedIds = status.data?.feedIds ?? [];
  const newItemCount = status.data?.newItemCount ?? 0;

  const refresh = useCallback(async () => {
    const outcomes = await run(feedIds);
    if (outcomes.length === 0) return;
    // A refresh the reader pressed puts its articles straight into the list;
    // they are already looking at the answer, so the banner would be a second
    // notification for one action.
    setSince(new Date().toISOString());
    setAnnouncement(refreshSummaryMessage(outcomes));
  }, [feedIds, run]);

  const showNewItems = useCallback(() => {
    setSince(new Date().toISOString());
    void queryClient.invalidateQueries({
      queryKey: trpc.ingestion.items.pathKey(),
    });
  }, []);

  return {
    announcement,
    feedCount: feedIds.length,
    isRefreshing,
    lastUpdatedAt: status.data?.lastUpdatedAt ?? null,
    newItemCount,
    progress,
    refresh,
    showNewItems,
  };
}
