import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { describeFeedFailure } from "@feedline-monorepo/feed-ingestion/failure-copy";
import type { inferRouterOutputs } from "@trpc/server";
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Hourglass,
  RotateCw,
} from "lucide-react";
import type { FeedHealthState } from "@/lib/feed-health";

export type SubscriptionRow =
  inferRouterOutputs<AppRouter>["ingestion"]["subscriptions"][number];

/**
 * Each state's icon and name. The Brand Kit's success and warning hues are too
 * light for small text on white, so colour goes on the icon, which always sits
 * beside the word; the words stay in the foreground colour.
 */
export const HEALTH_STATES: Record<
  FeedHealthState,
  { label: string; Icon: typeof CheckCircle2; iconClassName: string }
> = {
  active: {
    label: "Active",
    Icon: CheckCircle2,
    iconClassName: "text-success",
  },
  stale: { label: "Stale", Icon: Hourglass, iconClassName: "text-warning" },
  error: { label: "Error", Icon: AlertCircle, iconClassName: "text-error" },
};

export function feedFailure(
  feed: Pick<
    SubscriptionRow,
    "errorCategory" | "httpStatus" | "likelyPermanentFailureAt" | "nextRetryAt"
  >,
) {
  return describeFeedFailure({
    errorCategory: feed.errorCategory,
    httpStatus: feed.httpStatus,
    permanent: feed.likelyPermanentFailureAt !== null,
    nextRetryAt: feed.nextRetryAt,
  });
}

export function formatFetchTime(value: Date | string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function FailureKind({ kind }: { kind: "temporary" | "permanent" }) {
  const Icon = kind === "permanent" ? Ban : RotateCw;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-1.5 font-normal text-muted-foreground">
      <Icon aria-hidden="true" size={11} />
      {kind === "permanent" ? "Permanent" : "Temporary"}
    </span>
  );
}

export function FeedHealthBadge({
  feed,
}: {
  feed: Pick<
    SubscriptionRow,
    | "health"
    | "lastSuccessfulFetchAt"
    | "errorCategory"
    | "httpStatus"
    | "likelyPermanentFailureAt"
    | "nextRetryAt"
  >;
}) {
  const state = HEALTH_STATES[feed.health];
  const failure = feed.health === "error" ? feedFailure(feed) : null;

  return (
    <div className="mt-2 grid gap-1 text-xs">
      <span className="flex flex-wrap items-center gap-1.5 font-medium">
        <state.Icon
          aria-hidden="true"
          className={state.iconClassName}
          size={14}
        />
        <span>{state.label}</span>{" "}
        {failure ? <FailureKind kind={failure.kind} /> : null}
      </span>
      {failure ? (
        <p className="text-muted-foreground">
          <span className="font-medium text-error">{failure.label}.</span>{" "}
          {failure.detail} {failure.next}
        </p>
      ) : null}
      <span className="text-muted-foreground">
        {feed.lastSuccessfulFetchAt
          ? `Last successful fetch: ${formatFetchTime(feed.lastSuccessfulFetchAt)}`
          : "No successful fetch yet"}
      </span>
    </div>
  );
}
