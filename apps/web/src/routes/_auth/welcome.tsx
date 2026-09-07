import { Button } from "@feedline-monorepo/ui/components/button";
import { Checkbox } from "@feedline-monorepo/ui/components/checkbox";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, MinusCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  entryKey,
  groupSelectionState,
  toggleEntry,
  toggleGroup,
} from "@/lib/feed-selection";
import { getGuestPresentation } from "@/lib/guest-presentation";
import {
  chunkEntries,
  type OpmlImportOutcome,
  type OpmlImportReport,
  summarizeOutcomes,
} from "@/lib/opml-import";
import { STARTER_PACKS } from "@/lib/starter-packs";
import {
  ADD_CHUNK_SIZE,
  addProgressMessage,
  STARTER_PACK_GROUPS,
  selectedPackEntries,
} from "@/lib/welcome";
import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/welcome")({
  component: RouteComponent,
});

function RouteComponent() {
  const { session } = Route.useRouteContext();
  if (!session.data) return null;

  return getGuestPresentation(session.data.user).isGuest ? (
    <GuestNotice />
  ) : (
    <WelcomeView />
  );
}

function GuestNotice() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <header>
        <h1 className="font-semibold text-2xl">Welcome to Feedline</h1>
      </header>
      <section className="space-y-3 rounded-lg border p-5">
        <p>
          You are reading the curated collection as a guest, so there is nothing
          to set up. Create an account to keep your own feeds and read them from
          any device.
        </p>
        <Link className="underline underline-offset-4" to="/dashboard">
          Back to your reading
        </Link>
      </section>
    </div>
  );
}

function WelcomeView() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const packs = STARTER_PACKS;
  const groups = STARTER_PACK_GROUPS;

  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [feedUrl, setFeedUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [urlMessage, setUrlMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [report, setReport] = useState<OpmlImportReport | null>(null);

  // Exactly one step renders at a time. Adding has to be its own step, not an
  // overlay on the picker, or the Add button stays live under it and a second
  // click starts a concurrent run.
  const step = report ? "report" : progress ? "adding" : "choose";

  // Each step replaces the page's content, so send focus to the new heading
  // rather than leaving it on a control that no longer exists.
  useEffect(() => {
    if (step !== "choose") headingRef.current?.focus();
  }, [step]);

  const addOptions = trpc.onboarding.addFeeds.mutationOptions();
  const addFeeds = useMutation({
    mutationKey: addOptions.mutationKey,
    mutationFn: addOptions.mutationFn,
  });

  const completeOptions = trpc.preferences.completeOnboarding.mutationOptions();
  const completeOnboarding = useMutation({
    mutationKey: completeOptions.mutationKey,
    mutationFn: completeOptions.mutationFn,
  });

  const subscribeOptions = trpc.ingestion.subscribe.mutationOptions();
  const subscribeMutation = useMutation({
    mutationKey: subscribeOptions.mutationKey,
    mutationFn: subscribeOptions.mutationFn,
    onMutate: () => {
      setUrlError(null);
      setUrlMessage(null);
    },
    onError: (error) => setUrlError(error.message),
    onSuccess: (result) => {
      setFeedUrl("");
      setUrlMessage(
        result.status === "duplicate"
          ? `${result.title} is already in your feeds.`
          : `${result.title} was added to your feeds.`,
      );
      refreshFeedQueries();
    },
  });

  const selected = selectedPackEntries(selection, packs);

  function refreshFeedQueries() {
    for (const queryKey of [
      trpc.ingestion.subscriptions.queryKey(),
      trpc.ingestion.navigation.queryKey(),
      trpc.preferences.get.queryKey(),
    ]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }

  async function finish() {
    // Leaving is the reader's decision, so a failure to record it must not trap
    // them here. The worst case is being offered onboarding again next visit.
    try {
      const snapshot = await completeOnboarding.mutateAsync(undefined);
      // Write the fresh snapshot rather than invalidating: the dashboard guard
      // reads this cache on the very next tick, before a refetch could land.
      queryClient.setQueryData(trpc.preferences.get.queryKey(), snapshot);
    } catch {
      // Intentionally ignored; see above.
    }
    void navigate({ to: "/dashboard" });
  }

  async function addSelected() {
    const entries = selected;
    if (entries.length === 0) return;

    setProgress({ completed: 0, total: entries.length });

    const outcomes: OpmlImportOutcome[] = [];
    for (const chunk of chunkEntries(entries, ADD_CHUNK_SIZE)) {
      try {
        const result = await addFeeds.mutateAsync({ entries: chunk });
        outcomes.push(...result.outcomes);
      } catch {
        // A whole chunk failing is a transport problem, not a feed problem.
        for (const entry of chunk) {
          outcomes.push({
            feedUrl: entry.feedUrl,
            status: "failed",
            code: "request_failed",
            message: "This feed could not be reached. Try adding it again.",
          });
        }
      }
      setProgress({ completed: outcomes.length, total: entries.length });
    }

    setReport(summarizeOutcomes(outcomes));
    refreshFeedQueries();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <header className="flex items-start justify-between gap-6">
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="font-semibold text-2xl">Welcome to Feedline</h1>
          <p className="text-muted-foreground">
            Feedline collects writing from the sites you choose and keeps it in
            one place. Pick a few subjects to start with, or bring feeds you
            already follow.
          </p>
        </div>
        {step === "choose" ? (
          <Button
            className="min-h-11 shrink-0"
            onClick={() => void finish()}
            type="button"
            variant="ghost"
          >
            Skip for now
          </Button>
        ) : null}
      </header>

      {step === "choose" ? (
        <>
          <section
            aria-labelledby="welcome-packs-title"
            className="space-y-5 rounded-lg border p-5"
          >
            <div>
              <h2
                className="font-medium text-lg"
                id="welcome-packs-title"
                ref={headingRef}
                tabIndex={-1}
              >
                What do you want to read about?
              </h2>
              <p className="text-muted-foreground text-sm">
                Each subject adds a handful of well-known sites and becomes a
                category in your sidebar. Open one to choose individual sites.
                You can remove any of them later.
              </p>
            </div>

            <div className="space-y-4">
              {packs.map((pack, packIndex) => {
                const state = groupSelectionState(selection, groups, packIndex);
                const chosen = pack.feeds.filter((_feed, feedIndex) =>
                  selection.has(entryKey(packIndex, feedIndex)),
                ).length;

                return (
                  <section
                    aria-label={pack.name}
                    className="rounded-lg border"
                    key={pack.name}
                  >
                    <div className="flex items-start gap-3 p-4">
                      <Checkbox
                        aria-label={`Add the ${pack.name} feeds`}
                        checked={state === "all"}
                        className="mt-0.5"
                        indeterminate={state === "some"}
                        onCheckedChange={() =>
                          setSelection((current) =>
                            toggleGroup(current, groups, packIndex),
                          )
                        }
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <h3 className="font-medium">{pack.name}</h3>
                          <span className="text-muted-foreground text-xs">
                            {chosen > 0
                              ? `${chosen} of ${pack.feeds.length} chosen`
                              : `${pack.feeds.length} sites`}
                          </span>
                        </div>
                        <p className="text-muted-foreground text-sm">
                          {pack.description}
                        </p>
                        {/* The sources are the sell for a reader, so name them
                            before asking anyone to expand anything. */}
                        <p className="text-muted-foreground text-xs">
                          {describeSources(pack.feeds)}
                        </p>
                      </div>
                    </div>

                    <details className="border-t">
                      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm hover:bg-muted/40">
                        Choose sites in {pack.name}
                      </summary>
                      <ul>
                        {pack.feeds.map((feed, feedIndex) => {
                          const key = entryKey(packIndex, feedIndex);
                          return (
                            <li
                              className="flex items-start gap-3 border-t px-4 py-2"
                              key={key}
                            >
                              <Checkbox
                                aria-label={`Add ${feed.title}`}
                                checked={selection.has(key)}
                                className="mt-1"
                                onCheckedChange={() =>
                                  setSelection((current) =>
                                    toggleEntry(current, key),
                                  )
                                }
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium text-sm">
                                  {feed.title}
                                </p>
                                {feed.description ? (
                                  <p className="truncate text-muted-foreground text-xs">
                                    {feed.description}
                                  </p>
                                ) : null}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  </section>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                disabled={selected.length === 0}
                onClick={() => void addSelected()}
                size="lg"
                type="button"
              >
                {selected.length === 1
                  ? "Add 1 feed"
                  : `Add ${selected.length} feeds`}
              </Button>
              <p className="text-muted-foreground text-sm" role="status">
                {selected.length === 0
                  ? "Nothing selected yet."
                  : "Each site is checked before it is saved."}
              </p>
            </div>
          </section>

          <section
            aria-labelledby="welcome-direct-title"
            className="space-y-4 rounded-lg border p-5"
          >
            <div>
              <h2 className="font-medium text-lg" id="welcome-direct-title">
                Already follow some sites?
              </h2>
              <p className="text-muted-foreground text-sm">
                Add one by address, or bring your whole list across from another
                reader.
              </p>
            </div>

            <label className="grid gap-2 text-sm" htmlFor="welcome-feed-url">
              Feed or site address
            </label>
            <form
              aria-busy={subscribeMutation.isPending}
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                if (subscribeMutation.isPending) return;
                subscribeMutation.mutate({ url: feedUrl });
              }}
            >
              <input
                aria-describedby={
                  urlError ? "welcome-feed-url-error" : undefined
                }
                aria-invalid={urlError ? "true" : undefined}
                aria-required="true"
                autoComplete="url"
                className="min-h-11 min-w-0 flex-1 rounded-md border bg-background px-3 py-2"
                disabled={subscribeMutation.isPending}
                id="welcome-feed-url"
                inputMode="url"
                name="feedUrl"
                onChange={(event) => {
                  setFeedUrl(event.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="https://example.com/feed.xml"
                required
                spellCheck={false}
                type="url"
                value={feedUrl}
              />
              <Button
                className="min-h-11"
                disabled={subscribeMutation.isPending}
                type="submit"
                variant="outline"
              >
                {subscribeMutation.isPending ? "Checking feed…" : "Add feed"}
              </Button>
            </form>

            {urlError ? (
              <p id="welcome-feed-url-error" role="alert">
                {urlError}
              </p>
            ) : null}
            {urlMessage ? (
              <p aria-live="polite" role="status">
                {urlMessage}
              </p>
            ) : null}

            <p className="text-muted-foreground text-sm">
              Moving from another reader?{" "}
              <Link className="underline underline-offset-4" to="/feeds/import">
                Import an OPML file
              </Link>
              .
            </p>
          </section>
        </>
      ) : null}

      {step === "adding" && progress ? (
        <section
          aria-busy="true"
          aria-labelledby="welcome-adding-title"
          className="space-y-4 rounded-lg border p-5"
        >
          <h2
            className="font-medium text-lg"
            id="welcome-adding-title"
            ref={headingRef}
            tabIndex={-1}
          >
            Setting up your feeds
          </h2>
          <p className="text-muted-foreground text-sm">
            Each site is checked before it is saved, so this takes a moment.
          </p>
          <progress
            className="w-full"
            max={progress.total}
            value={progress.completed}
          >
            {progress.completed} of {progress.total}
          </progress>
          <p aria-live="polite" className="sr-only" role="status">
            {addProgressMessage(progress.completed, progress.total)}
          </p>
          <p className="text-sm">
            {progress.completed} of {progress.total} added
          </p>
        </section>
      ) : null}

      {report ? (
        <section
          aria-labelledby="welcome-report-title"
          className="space-y-5 rounded-lg border p-5"
        >
          <div>
            <h2
              className="font-medium text-lg"
              id="welcome-report-title"
              ref={headingRef}
              tabIndex={-1}
            >
              {report.added.length > 0
                ? "Your reading line is ready"
                : "Nothing was added"}
            </h2>
            <p
              aria-live="polite"
              className="text-muted-foreground text-sm"
              role="status"
            >
              {report.added.length} added, {report.duplicates.length} already in
              your feeds, {report.failed.length} could not be added.
            </p>
          </div>

          <ReportSection
            items={report.added.map((item) => ({
              key: item.feedUrl,
              primary: item.title,
              secondary: item.feedUrl,
            }))}
            title="Added"
            tone="added"
          />
          <ReportSection
            items={report.duplicates.map((url) => ({
              key: url,
              primary: url,
              secondary: "Already in your feeds",
            }))}
            title="Skipped"
            tone="skipped"
          />
          <ReportSection
            items={report.failed.map((item) => ({
              key: item.feedUrl,
              primary: item.feedUrl,
              secondary: item.message,
            }))}
            title="Not added"
            tone="failed"
          />

          <div className="space-y-3">
            <p className="text-muted-foreground text-sm">
              Articles arrive as each site is fetched. From here you can group
              feeds into your own categories, switch reading layouts, and search
              everything you follow.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void finish()} size="lg" type="button">
                Go to my dashboard
              </Button>
              <Button
                onClick={() => {
                  setReport(null);
                  setProgress(null);
                  setSelection(new Set());
                }}
                size="lg"
                type="button"
                variant="outline"
              >
                Choose more feeds
              </Button>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function ReportSection({
  items,
  title,
  tone,
}: {
  items: Array<{ key: string; primary: string; secondary: string }>;
  title: string;
  tone: "added" | "skipped" | "failed";
}) {
  if (items.length === 0) return null;

  const Icon =
    tone === "added"
      ? CheckCircle2
      : tone === "failed"
        ? AlertCircle
        : MinusCircle;

  return (
    <section aria-labelledby={`welcome-report-${tone}`} className="space-y-2">
      <h3
        className="flex items-center gap-2 font-medium text-sm"
        id={`welcome-report-${tone}`}
      >
        <Icon aria-hidden="true" className="size-4" />
        {title} ({items.length})
      </h3>
      <ul className="border">
        {items.map((item) => (
          <li className="border-b px-3 py-2 last:border-b-0" key={item.key}>
            <p className="truncate text-sm">{item.primary}</p>
            <p className="truncate text-muted-foreground text-xs">
              {item.secondary}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function describeSources(feeds: ReadonlyArray<{ title: string }>): string {
  const shown = feeds.slice(0, 3).map((feed) => feed.title);
  const remaining = feeds.length - shown.length;
  return remaining > 0
    ? `${shown.join(", ")} and ${remaining} more`
    : shown.join(", ");
}
