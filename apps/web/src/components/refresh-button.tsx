import { RefreshCw } from "lucide-react";

import { OFFLINE_NOTICE_ID } from "@/components/offline-notice";
import {
  type RefreshProgress,
  refreshProgressLabel,
} from "@/lib/refresh-status";
import { useOnlineStatus } from "@/lib/use-online-status";

/**
 * The name stays "Refresh" for the whole interaction — renaming it mid-press
 * would change its accessible name under someone's cursor. Progress is a
 * determinate bar with a text label instead, so nothing is carried by the
 * spinning icon alone.
 */
export function RefreshButton({
  compact = false,
  disabled = false,
  label,
  onRefresh,
  progress,
}: {
  /** Drops the visible word in the split pane, where the column is 22rem. */
  compact?: boolean;
  disabled?: boolean;
  /** Names the scope, e.g. "Refresh Frontend". Required: compact shows no text. */
  label: string;
  onRefresh: () => void;
  progress: RefreshProgress | null;
}) {
  const isRefreshing = progress !== null;
  const online = useOnlineStatus();

  return (
    <div className="min-w-0">
      <button
        aria-busy={isRefreshing}
        // Offline, it stays focusable so the offline notice it points to can
        // be reached, and says why without renaming the control.
        aria-describedby={online ? undefined : OFFLINE_NOTICE_ID}
        aria-disabled={online ? undefined : true}
        aria-label={label}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md border bg-background font-medium text-sm transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 ${
          compact ? "min-w-11" : "px-3"
        }`}
        disabled={disabled || isRefreshing}
        onClick={online ? onRefresh : undefined}
        type="button"
      >
        <RefreshCw
          aria-hidden="true"
          className={isRefreshing ? "motion-safe:animate-spin" : undefined}
          size={16}
        />
        {compact ? null : "Refresh"}
      </button>
      {progress ? (
        <div className="mt-2">
          <div
            aria-label={refreshProgressLabel(progress)}
            aria-valuemax={progress.total}
            aria-valuemin={0}
            aria-valuenow={progress.completed}
            className="h-1 w-full overflow-hidden rounded-full bg-border-subtle"
            role="progressbar"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-200 motion-reduce:transition-none"
              style={{
                width: `${Math.round((progress.completed / progress.total) * 100)}%`,
              }}
            />
          </div>
          <p className="mt-1 text-muted-foreground text-xs tabular-nums">
            {refreshProgressLabel(progress)}
          </p>
        </div>
      ) : null}
    </div>
  );
}
