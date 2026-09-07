import { RefreshCw } from "lucide-react";

import { feedRefreshMessage } from "@/lib/refresh-status";
import { useFeedRefreshRunner } from "@/lib/use-refresh";

/**
 * Refreshes one feed and hands its result back as a sentence. Owning its own
 * runner keeps each row's busy state to itself, so a slow feed never disables
 * the button beside it.
 *
 * Both feed lists use this, which is what keeps a guest's refresh and a
 * registered reader's from drifting apart.
 */
export function FeedRefreshButton({
  feedId,
  onResult,
  title,
}: {
  feedId: string;
  onResult: (message: string, failed: boolean) => void;
  title: string;
}) {
  const { run, isRefreshing } = useFeedRefreshRunner();

  async function refresh() {
    const [outcome] = await run([feedId]);
    if (!outcome) return;
    onResult(
      `${title}: ${feedRefreshMessage(outcome)}`,
      outcome.outcome === "failed",
    );
  }

  return (
    <button
      aria-busy={isRefreshing}
      aria-label={`Refresh ${title}`}
      className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-60"
      disabled={isRefreshing}
      onClick={() => void refresh()}
      type="button"
    >
      <RefreshCw
        aria-hidden="true"
        className={isRefreshing ? "motion-safe:animate-spin" : undefined}
        size={14}
      />
      Refresh
    </button>
  );
}
