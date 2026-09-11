import { RefreshCw } from "lucide-react";

import { OFFLINE_NOTICE_ID } from "@/components/offline-notice";
import { feedRefreshMessage } from "@/lib/refresh-status";
import { useOnlineStatus } from "@/lib/use-online-status";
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
  label = "Refresh",
}: {
  feedId: string;
  onResult: (message: string, failed: boolean) => void;
  title: string;
  /**
   * For a surface that already has a "Refresh {title}" control nearby — a
   * feed's own list does — so the two are not one name for one action twice.
   * The accessible name leads with it, so the words on the button are the
   * words that name it.
   */
  label?: string;
}) {
  const { run, isRefreshing } = useFeedRefreshRunner();
  const online = useOnlineStatus();

  async function refresh() {
    if (!online) return;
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
      // Offline, it stays focusable so the reason it points to can be reached.
      aria-describedby={online ? undefined : OFFLINE_NOTICE_ID}
      aria-disabled={online ? undefined : true}
      aria-label={`${label} ${title}`}
      className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
      disabled={isRefreshing}
      onClick={() => void refresh()}
      type="button"
    >
      <RefreshCw
        aria-hidden="true"
        className={isRefreshing ? "motion-safe:animate-spin" : undefined}
        size={14}
      />
      {label}
    </button>
  );
}
