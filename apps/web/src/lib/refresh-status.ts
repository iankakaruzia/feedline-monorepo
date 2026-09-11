import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { describeFeedFailure } from "@feedline-monorepo/feed-ingestion/failure-copy";
import type { inferRouterOutputs } from "@trpc/server";

/**
 * Refresh requests in flight at once, one feed each. Four matches what the
 * fetch gateway will serve at once — it refuses rather than queues, so more
 * would mostly come back busy — and a slow feed only ever holds one of them.
 */
export const REFRESH_CONCURRENCY = 4;

export type RefreshProgress = { completed: number; total: number };

/**
 * Why the browser never heard back about a feed. This is a verdict on our own
 * request, not on the feed, and never reaches the server.
 */
export type NotCheckedReason = "offline" | "unreachable" | "timed_out";

export type RefreshOutcome =
  | inferRouterOutputs<AppRouter>["ingestion"]["refresh"]["results"][number]
  | { feedId: string; outcome: "not_checked"; reason: NotCheckedReason };

function count(value: number, singular: string) {
  return `${value} ${singular}${value === 1 ? "" : "s"}`;
}

function was(value: number) {
  return value === 1 ? "was" : "were";
}

function wasNot(value: number) {
  return value === 1 ? "wasn't" : "weren't";
}

export function refreshProgressLabel({ completed, total }: RefreshProgress) {
  return `Checked ${completed} of ${count(total, "feed")}`;
}

export function newItemsLabel(value: number) {
  return count(value, "new article");
}

const NOT_CHECKED_MESSAGES: Record<NotCheckedReason, string> = {
  offline: "Not checked. You're offline.",
  unreachable:
    "Not checked. Feedline couldn't be reached. Try again in a moment.",
  timed_out:
    "Not checked. Feedline took too long to answer. Try again in a moment.",
};

export function feedRefreshMessage(outcome: RefreshOutcome) {
  switch (outcome.outcome) {
    case "updated":
      return `${newItemsLabel(outcome.newItemCount)}.`;
    case "unchanged":
      return "No new articles.";
    case "in_progress":
      return "This feed is already refreshing.";
    case "busy":
      return "Feedline was busy. Try this feed again in a moment.";
    case "not_checked":
      return NOT_CHECKED_MESSAGES[outcome.reason];
    default: {
      const failure = describeFeedFailure({
        errorCategory: outcome.errorCategory,
        httpStatus: outcome.httpStatus,
        permanent: outcome.permanent,
        nextRetryAt: outcome.retryAt,
      });
      return `${failure.label}. ${failure.detail} ${failure.next}`;
    }
  }
}

export function refreshSummaryMessage(outcomes: readonly RefreshOutcome[]) {
  let newItemCount = 0;
  let inProgress = 0;
  let busy = 0;
  let failed = 0;
  let offline = 0;
  let unanswered = 0;
  for (const result of outcomes) {
    if (result.outcome === "updated") newItemCount += result.newItemCount;
    if (result.outcome === "in_progress") inProgress += 1;
    if (result.outcome === "busy") busy += 1;
    if (result.outcome === "failed") failed += 1;
    if (result.outcome === "not_checked") {
      if (result.reason === "offline") offline += 1;
      else unanswered += 1;
    }
  }

  // A feed another run holds, or one whose request never came back, was not
  // checked by this one; counting it would overstate what just happened.
  const checked = outcomes.length - inProgress - offline - unanswered;
  if (checked === 0 && offline === 0 && unanswered === 0) {
    return inProgress === 1
      ? "This feed is already refreshing."
      : "These feeds are already refreshing.";
  }

  const sentences: string[] = [];
  if (checked > 0) {
    sentences.push(
      `Checked ${count(checked, "feed")}.`,
      newItemCount > 0 ? `${newItemsLabel(newItemCount)}.` : "Nothing new.",
    );
  }
  if (inProgress > 0) {
    sentences.push(`${inProgress} ${was(inProgress)} already refreshing.`);
  }
  if (busy > 0) {
    sentences.push(`${busy} ${was(busy)} busy.`);
  }
  if (failed > 0) {
    sentences.push(`${failed} couldn't be refreshed.`);
  }
  if (offline > 0) {
    sentences.push(
      `${offline} ${wasNot(offline)} checked because you're offline.`,
    );
  }
  if (unanswered > 0) {
    sentences.push(
      `${unanswered} ${wasNot(unanswered)} checked because Feedline didn't answer.`,
    );
  }
  return sentences.join(" ");
}
