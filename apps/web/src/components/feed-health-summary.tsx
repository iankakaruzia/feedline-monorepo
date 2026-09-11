import { HEALTH_STATES } from "@/components/feed-health-badge";
import { useFeedHealth } from "@/components/feed-health-provider";
import { getFeedHealthStatus } from "@/lib/guest-presentation";

/**
 * How the whole library is doing: one count per state, with errors split into
 * the ones Feedline expects to pass and the ones it does not. The sidebar's
 * "need attention" link lands here.
 */
export function FeedHealthSummary() {
  const { counts, failing, isPending, isError, retry } = useFeedHealth();
  const status = getFeedHealthStatus({ isError, isPending });

  return (
    <section
      aria-labelledby="feed-health-title"
      className="scroll-mt-4 rounded-md border p-3"
      id="feed-health"
    >
      <h3 className="font-medium text-sm" id="feed-health-title">
        Feed health
      </h3>
      {counts ? (
        <>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {(["active", "stale", "error"] as const).map((state) => {
              const { Icon, iconClassName, label } = HEALTH_STATES[state];
              return (
                <li className="flex items-center gap-1.5" key={state}>
                  <Icon
                    aria-hidden="true"
                    className={iconClassName}
                    size={14}
                  />
                  <span className="font-medium tabular-nums">
                    {counts[state]}
                  </span>{" "}
                  {label.toLowerCase()}
                </li>
              );
            })}
          </ul>
          {counts.error > 0 && failing ? (
            <p className="mt-1 text-muted-foreground text-xs">
              {failing.temporary} temporary · {failing.permanent} permanent
            </p>
          ) : null}
        </>
      ) : null}
      {status.kind === "loading" ? (
        <p
          aria-live={status.ariaLive}
          className="mt-2 text-sm"
          role={status.role}
        >
          {status.message}
        </p>
      ) : null}
      {status.kind === "error" ? (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          {/* Only the message is announced; a control inside the alert
              would be re-announced on every retry render. */}
          <p role={status.role}>{status.message}</p>
          <button
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-3 text-sm"
            onClick={retry}
            type="button"
          >
            {status.actionLabel}
          </button>
        </div>
      ) : null}
    </section>
  );
}
