import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  describeHealthTransitions,
  type FeedHealthCounts,
  type FeedHealthEntry,
} from "@/lib/feed-health";
import { queryClient, trpc } from "@/utils/trpc";

/**
 * How long a refresh the reader pressed keeps its feeds out of the background
 * announcements. It covers the run itself — whose requests may take the full
 * client timeout — and the refetch that follows it.
 */
const ACKNOWLEDGED_MS = 60_000;

type FeedHealthContextValue = {
  counts: FeedHealthCounts | undefined;
  failing: { temporary: number; permanent: number } | undefined;
  byFeedId: ReadonlyMap<string, FeedHealthEntry>;
  isPending: boolean;
  isError: boolean;
  retry(): void;
  /** Feeds whose change of state the reader has already been told about. */
  acknowledge(feedIds: readonly string[]): void;
};

const EMPTY: ReadonlyMap<string, FeedHealthEntry> = new Map();

const FeedHealthContext = createContext<FeedHealthContextValue>({
  counts: undefined,
  failing: undefined,
  byFeedId: EMPTY,
  isPending: false,
  isError: false,
  retry: () => undefined,
  acknowledge: () => undefined,
});

/**
 * The names the sidebar shows, read from the navigation cache at the moment a
 * change is announced; a name arriving later is no reason to announce again.
 */
function feedTitles() {
  const titles = new Map<string, string>();
  const snapshot = queryClient.getQueryData(
    trpc.ingestion.navigation.queryKey(),
  );
  if (!snapshot) return titles;
  for (const group of [...snapshot.categories, snapshot.uncategorized]) {
    for (const feed of group.feeds) {
      titles.set(feed.feedId, feed.customTitle ?? feed.title);
    }
  }
  return titles;
}

function changed(
  previous: readonly FeedHealthEntry[],
  next: readonly FeedHealthEntry[],
) {
  const before = new Map(previous.map((entry) => [entry.feedId, entry]));
  return next.some((entry) => {
    const was = before.get(entry.feedId);
    return (
      was !== undefined &&
      (was.health !== entry.health || was.permanent !== entry.permanent)
    );
  });
}

/**
 * Watches the health of every followed feed for the whole signed-in app, so the
 * sidebar, `/feeds` and a failing feed's list read one answer, and a feed that
 * recovers or breaks in the background is announced once — not by each
 * surface that happens to be showing it.
 *
 * It polls on the cadence the reader chose, and not at all on manual only, the
 * same promise the refresh control makes.
 */
export function FeedHealthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const preferences = useQuery(trpc.preferences.get.queryOptions());
  const refreshInterval = preferences.data?.refreshInterval ?? 0;
  const health = useQuery({
    ...trpc.ingestion.health.queryOptions(),
    refetchInterval: refreshInterval > 0 ? refreshInterval * 1000 : false,
    refetchIntervalInBackground: false,
  });
  const previous = useRef<readonly FeedHealthEntry[] | undefined>(undefined);
  const acknowledged = useRef(new Map<string, number>());
  const [announcement, setAnnouncement] = useState("");

  const entries = health.data?.feeds;
  useEffect(() => {
    if (!entries) return;
    const now = Date.now();
    const quiet = new Set<string>();
    for (const [feedId, until] of acknowledged.current) {
      if (until > now) quiet.add(feedId);
      else acknowledged.current.delete(feedId);
    }
    const before = previous.current;
    previous.current = entries;
    if (!before) return;
    const sentence = describeHealthTransitions(
      before,
      entries,
      feedTitles(),
      quiet,
    );
    if (sentence) setAnnouncement(sentence);
    // A feed that changed state has a new reason, retry time and unread count
    // to show; refetching them in place is what keeps the badges honest
    // without moving anything the reader is looking at.
    if (changed(before, entries)) {
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    }
  }, [entries]);

  const acknowledge = useCallback((feedIds: readonly string[]) => {
    const until = Date.now() + ACKNOWLEDGED_MS;
    for (const feedId of feedIds) acknowledged.current.set(feedId, until);
  }, []);

  const { refetch } = health;
  const retry = useCallback(() => void refetch(), [refetch]);

  const byFeedId = useMemo(
    () =>
      entries ? new Map(entries.map((entry) => [entry.feedId, entry])) : EMPTY,
    [entries],
  );

  const value = useMemo<FeedHealthContextValue>(
    () => ({
      counts: health.data?.counts,
      failing: health.data?.failing,
      byFeedId,
      isPending: health.isPending,
      isError: health.isError && !health.data,
      retry,
      acknowledge,
    }),
    [
      health.data,
      health.isPending,
      health.isError,
      byFeedId,
      retry,
      acknowledge,
    ],
  );

  return (
    <FeedHealthContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="sr-only" role="status">
        {announcement}
      </div>
    </FeedHealthContext.Provider>
  );
}

export function useFeedHealth() {
  return useContext(FeedHealthContext);
}
