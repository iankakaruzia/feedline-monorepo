import type { RefreshFeedOutcome } from "@feedline-monorepo/api/refresh";

/**
 * Feeds sent per refresh request. The server accepts eight; four keeps each
 * request short and matches what the fetch gateway will serve at once, the
 * same reasoning OPML import uses.
 */
export const REFRESH_CHUNK_SIZE = 4;

export type RefreshProgress = { completed: number; total: number };

function count(value: number, singular: string) {
  return `${value} ${singular}${value === 1 ? "" : "s"}`;
}

export function refreshProgressLabel({ completed, total }: RefreshProgress) {
  return `Checked ${completed} of ${count(total, "feed")}`;
}

export function newItemsLabel(value: number) {
  return count(value, "new article");
}

/**
 * Why a feed's last fetch failed. Shared with the feed health badge, which can
 * reach it with no category at all — a feed can be in error with no failing
 * attempt row left to name — so every branch says something.
 */
export function feedFailureReason(
  errorCategory: string | null,
  permanent: boolean,
): string {
  if (permanent) {
    return errorCategory === "not_found"
      ? "Permanent 404 failure. This feed may no longer be available."
      : "Permanent policy failure. Check the feed URL or access policy.";
  }
  switch (errorCategory) {
    case "timeout":
      return "Temporary timeout. Automatic retry is scheduled.";
    case "network":
      return "Temporary network failure. Automatic retry is scheduled.";
    case "server_error":
      return "Temporary server error (5xx). Automatic retry is scheduled.";
    case "rate_limited":
      return "The feed asked us to slow down. Automatic retry is scheduled.";
    case "malformed_feed":
      return "The feed response was malformed. Automatic retry is scheduled.";
    default:
      return "Temporary feed failure. Automatic retry is scheduled.";
  }
}

export function feedRefreshMessage(outcome: RefreshFeedOutcome) {
  switch (outcome.outcome) {
    case "updated":
      return `${newItemsLabel(outcome.newItemCount)}.`;
    case "unchanged":
      return "No new articles.";
    case "in_progress":
      return "This feed is already refreshing.";
    case "busy":
      return "Feedline was busy. Try this feed again in a moment.";
    default:
      return feedFailureReason(outcome.errorCategory, outcome.permanent);
  }
}

export function refreshSummaryMessage(outcomes: readonly RefreshFeedOutcome[]) {
  let newItemCount = 0;
  let inProgress = 0;
  let busy = 0;
  let failed = 0;
  for (const result of outcomes) {
    if (result.outcome === "updated") newItemCount += result.newItemCount;
    if (result.outcome === "in_progress") inProgress += 1;
    if (result.outcome === "busy") busy += 1;
    if (result.outcome === "failed") failed += 1;
  }

  // A feed another run holds was not checked by this one, so counting it would
  // overstate what just happened.
  const checked = outcomes.length - inProgress;
  if (checked === 0) {
    return inProgress === 1
      ? "This feed is already refreshing."
      : "These feeds are already refreshing.";
  }

  const sentences = [
    `Checked ${count(checked, "feed")}.`,
    newItemCount > 0 ? `${newItemsLabel(newItemCount)}.` : "Nothing new.",
  ];
  if (inProgress > 0) {
    sentences.push(
      `${inProgress} ${inProgress === 1 ? "was" : "were"} already refreshing.`,
    );
  }
  if (busy > 0) {
    sentences.push(`${busy} ${busy === 1 ? "was" : "were"} busy.`);
  }
  if (failed > 0) {
    sentences.push(`${failed} could not be reached.`);
  }
  return sentences.join(" ");
}
