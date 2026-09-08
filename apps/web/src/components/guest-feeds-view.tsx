import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { AlertCircle, CheckCircle2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { ExportOpmlButton } from "@/components/export-opml-button";
import { FeedRefreshButton } from "@/components/feed-refresh-button";
import {
  getGuestHealthStatus,
  getGuestSubscriptionsStatus,
} from "@/lib/guest-presentation";
import { feedFailureReason } from "@/lib/refresh-status";

type RouterOutputs = inferRouterOutputs<AppRouter>;
type Subscriptions = RouterOutputs["ingestion"]["subscriptions"];
type Health = RouterOutputs["ingestion"]["health"];

type QueryResult<T> = {
  data: T | undefined;
  isError: boolean;
  isPending: boolean;
};

export function FeedHealth({
  health,
  lastSuccessfulFetchAt,
  errorCategory,
  likelyPermanentFailureAt,
}: {
  health: "active" | "stale" | "error";
  lastSuccessfulFetchAt: Date | string | null;
  errorCategory: string | null;
  likelyPermanentFailureAt: Date | string | null;
}) {
  const details =
    health === "active"
      ? { label: "Active", className: "text-emerald-600", Icon: CheckCircle2 }
      : health === "stale"
        ? { label: "Stale", className: "text-amber-600", Icon: TriangleAlert }
        : { label: "Error", className: "text-destructive", Icon: AlertCircle };
  const failure =
    health === "error"
      ? feedFailureReason(errorCategory, likelyPermanentFailureAt !== null)
      : null;

  return (
    <div className="mt-2 grid gap-1 text-xs">
      <span
        className={`flex items-center gap-1 font-medium ${details.className}`}
      >
        <details.Icon aria-hidden="true" size={14} />
        <span>{details.label}</span>
      </span>
      <span className="text-muted-foreground">
        {lastSuccessfulFetchAt
          ? `Last successful fetch: ${formatDate(lastSuccessfulFetchAt)}`
          : "No successful fetch yet"}
      </span>
      {failure ? <span className="text-destructive">{failure}</span> : null}
    </div>
  );
}

export function GuestFeedsView({
  subscriptions,
  health,
  returnTo,
}: {
  subscriptions: QueryResult<Subscriptions>;
  health: QueryResult<Health> & { refetch: () => Promise<unknown> };
  returnTo: string;
}) {
  const [refreshResult, setRefreshResult] = useState<{
    message: string;
    failed: boolean;
  } | null>(null);
  const healthStatus = getGuestHealthStatus(health);
  const subscriptionsStatus = getGuestSubscriptionsStatus({
    isError: subscriptions.isError,
    isPending: subscriptions.isPending,
    subscriptionCount: subscriptions.data?.length,
  });

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <header>
        <h1 className="font-semibold text-2xl">Feeds</h1>
        <p className="text-muted-foreground">
          Explore the curated guest collection. Feed management is available
          with an account.
        </p>
      </header>

      <section
        aria-labelledby="guest-feeds-title"
        className="space-y-5 rounded-lg border p-5"
      >
        <div>
          <h2 className="font-medium text-lg" id="guest-feeds-title">
            Curated feeds
          </h2>
          <p className="text-muted-foreground text-sm">
            These sources are included for every guest and are read-only.
          </p>
        </div>

        {health.data ? (
          <section
            aria-labelledby="guest-feed-health-summary"
            className="rounded-md border p-3"
          >
            <h3 className="font-medium text-sm" id="guest-feed-health-summary">
              Feed health
            </h3>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {(["active", "stale", "error"] as const).map((healthName) => (
                <span key={healthName}>
                  {health.data?.counts.find(
                    (entry) => entry.health === healthName,
                  )?.count ?? 0}{" "}
                  {healthName}
                </span>
              ))}
            </div>
          </section>
        ) : null}
        {healthStatus.kind === "loading" ? (
          <p aria-live={healthStatus.ariaLive} role={healthStatus.role}>
            {healthStatus.message}
          </p>
        ) : null}
        {healthStatus.kind === "error" ? (
          <div className="flex flex-wrap items-center gap-3">
            {/* Only the message is announced; a control inside the alert
                would be re-announced on every retry render. */}
            <p role={healthStatus.role}>{healthStatus.message}</p>
            <button
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-3 text-sm"
              onClick={() => void health.refetch()}
              type="button"
            >
              {healthStatus.actionLabel}
            </button>
          </div>
        ) : null}

        {subscriptionsStatus.kind === "loading" ? (
          <p
            aria-live={subscriptionsStatus.ariaLive}
            role={subscriptionsStatus.role}
          >
            {subscriptionsStatus.message}
          </p>
        ) : null}
        {subscriptionsStatus.kind === "error" ? (
          <p role={subscriptionsStatus.role}>{subscriptionsStatus.message}</p>
        ) : null}
        {subscriptionsStatus.kind === "empty" ? (
          <p className="rounded-md border border-dashed p-3 text-muted-foreground text-sm">
            {subscriptionsStatus.message}
          </p>
        ) : null}
        {subscriptions.data?.length ? (
          <ul
            aria-label="Curated guest feeds"
            className="grid gap-3 sm:grid-cols-2"
          >
            {subscriptions.data.map((feed) => (
              <li className="flex gap-3 rounded-md border p-3" key={feed.id}>
                <img
                  alt=""
                  className="mt-1 size-8 rounded object-contain"
                  height="32"
                  src={
                    feed.iconUrl ??
                    `${new URL(feed.canonicalUrl).origin}/favicon.ico`
                  }
                  width="32"
                />
                <div className="min-w-0">
                  <h3 className="font-medium">
                    {feed.customTitle ?? feed.title}
                  </h3>
                  <p className="line-clamp-2 text-muted-foreground text-sm">
                    {feed.description ?? "No description available."}
                  </p>
                  <a
                    className="block truncate text-muted-foreground text-xs underline"
                    href={feed.canonicalUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {feed.canonicalUrl}
                  </a>
                  <FeedHealth
                    errorCategory={feed.errorCategory}
                    health={feed.health}
                    lastSuccessfulFetchAt={feed.lastSuccessfulFetchAt}
                    likelyPermanentFailureAt={feed.likelyPermanentFailureAt}
                  />
                  <FeedRefreshButton
                    feedId={feed.feedId}
                    onResult={(message, failed) =>
                      setRefreshResult({ message, failed })
                    }
                    title={feed.customTitle ?? feed.title}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {refreshResult ? (
          <p
            className="text-sm"
            role={refreshResult.failed ? "alert" : "status"}
          >
            {refreshResult.message}
          </p>
        ) : null}
        <ExportOpmlButton subscriptionCount={subscriptions.data?.length} />
      </section>

      <aside
        aria-labelledby="guest-account-invitation-title"
        className="space-y-3 rounded-lg border bg-muted/40 p-5"
      >
        <h2
          className="font-semibold text-lg"
          id="guest-account-invitation-title"
        >
          Make these feeds your own
        </h2>
        <p className="text-muted-foreground text-sm">
          Create an account to add and organize permanent custom feeds, choose
          how often they refresh on their own, keep your current reading setup,
          and sync across devices.
        </p>
        <Link
          className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          data-guest-create-account
          search={{ returnTo }}
          to="/login"
        >
          Create Account
        </Link>
      </aside>
    </div>
  );
}

function formatDate(value: Date | string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
