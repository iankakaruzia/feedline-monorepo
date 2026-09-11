import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { ExportOpmlButton } from "@/components/export-opml-button";
import {
  FeedHealthBadge,
  type SubscriptionRow,
} from "@/components/feed-health-badge";
import { FeedHealthSummary } from "@/components/feed-health-summary";
import { FeedRefreshButton } from "@/components/feed-refresh-button";
import { getGuestSubscriptionsStatus } from "@/lib/guest-presentation";

type QueryResult<T> = {
  data: T | undefined;
  isError: boolean;
  isPending: boolean;
};

export function GuestFeedsView({
  subscriptions,
  returnTo,
}: {
  subscriptions: QueryResult<SubscriptionRow[]>;
  returnTo: string;
}) {
  const [refreshResult, setRefreshResult] = useState<{
    message: string;
    failed: boolean;
  } | null>(null);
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

        <FeedHealthSummary />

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
                  <FeedHealthBadge feed={feed} />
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
