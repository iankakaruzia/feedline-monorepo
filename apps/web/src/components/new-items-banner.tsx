import { ArrowUp } from "lucide-react";

import { newItemsLabel } from "@/lib/refresh-status";

/**
 * Articles that arrived while someone was reading. Nothing moves until they
 * press Show, so scroll position and the row under the cursor survive.
 *
 * It announces itself politely and never takes focus — the reader is mid
 * sentence somewhere else.
 */
export function NewItemsBanner({
  count,
  onShow,
}: {
  count: number;
  onShow: () => void;
}) {
  return (
    <div aria-live="polite" role="status">
      {count > 0 ? (
        <div className="sticky top-0 z-10 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-unread-indicator/40 bg-background px-3 py-2 shadow-sm">
          <p className="flex items-center gap-2 font-medium text-sm">
            <ArrowUp
              aria-hidden="true"
              className="text-unread-indicator"
              size={16}
            />
            {newItemsLabel(count)}
          </p>
          <button
            className="inline-flex min-h-11 items-center rounded-md px-3 font-medium text-sm underline-offset-4 hover:bg-accent hover:text-accent-foreground hover:no-underline"
            onClick={onShow}
            type="button"
          >
            Show
          </button>
        </div>
      ) : null}
    </div>
  );
}
