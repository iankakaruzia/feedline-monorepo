import { useQuery } from "@tanstack/react-query";
import { Link, useMatchRoute, useRouteContext } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  checklistProgressLabel,
  dismissChecklist,
  getChecklistSteps,
  isChecklistComplete,
  isChecklistDismissed,
} from "@/lib/getting-started";
import { getGuestPresentation } from "@/lib/guest-presentation";
import type { FeedLayout } from "@/lib/layout-preference";
import { countNavigationFeeds } from "@/lib/welcome";
import { trpc } from "@/utils/trpc";

/**
 * A quiet next-steps list for a reader who has just finished onboarding.
 *
 * It is not a tour: it takes no focus, blocks nothing, and disappears on its
 * own once every step is done. It only appears for a registered reader who has
 * started following something — before that the empty states are already
 * saying what to do, and two sets of instructions would be one too many.
 */
export function GettingStartedChecklist() {
  const { session } = useRouteContext({ from: "/_auth" });
  const user = session.data?.user;
  const ownerId = user?.id;
  const isGuest = user ? getGuestPresentation(user).isGuest : true;

  const matchRoute = useMatchRoute();
  const navigation = useQuery(trpc.ingestion.navigation.queryOptions());
  const preferences = useQuery(trpc.preferences.get.queryOptions());
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    setDismissed(ownerId ? isChecklistDismissed(ownerId) : true);
  }, [ownerId]);

  if (isGuest || !ownerId || dismissed) return null;
  // Onboarding is still in progress on /welcome, which gives its own guidance.
  // Two sets of next steps on one screen is one too many.
  if (matchRoute({ to: "/welcome" })) return null;
  if (!navigation.data || !preferences.data) return null;

  const feedCount = countNavigationFeeds(navigation.data);
  if (feedCount === 0) return null;

  const steps = getChecklistSteps({
    feedCount,
    categoryCount: preferences.data.categories.length,
    layout: preferences.data.layout as FeedLayout,
  });
  if (isChecklistComplete(steps)) return null;

  return (
    <aside
      aria-labelledby="getting-started-title"
      className="border-b bg-muted/30 px-3 py-3"
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-start gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2 className="font-medium text-sm" id="getting-started-title">
              Getting started
            </h2>
            <span className="text-muted-foreground text-xs">
              {checklistProgressLabel(steps)}
            </span>
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
            {steps.map((step) => (
              <li className="flex items-start gap-2 text-sm" key={step.id}>
                {/* An icon plus the word carries the state, so it never rests
                    on colour alone. */}
                {step.done ? (
                  <Check
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-success"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 rounded-full border border-muted-foreground/50"
                  />
                )}
                <span className="min-w-0">
                  <span className={step.done ? "text-muted-foreground" : ""}>
                    {step.title}
                  </span>
                  <span className="sr-only">
                    {step.done ? " — done" : " — not done yet"}
                  </span>
                  {step.done ? null : (
                    <>
                      {" "}
                      <Link
                        className="underline underline-offset-4"
                        to="/feeds"
                      >
                        {step.actionLabel}
                      </Link>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <button
          aria-label="Dismiss getting started"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-muted"
          onClick={() => {
            dismissChecklist(ownerId);
            setDismissed(true);
            // Dismissing removes this button, so hand focus to the shell
            // heading rather than dropping it on the document.
            document
              .querySelector<HTMLElement>("[data-app-shell-heading]")
              ?.focus();
          }}
          type="button"
        >
          <X aria-hidden="true" size={16} />
        </button>
      </div>
    </aside>
  );
}
