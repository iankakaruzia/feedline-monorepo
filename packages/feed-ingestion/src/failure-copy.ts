/**
 * Why a feed failed and what happens next, in the words a reader is shown.
 *
 * It lives beside `FetchFailureCode` so the server and the browser share one
 * vocabulary. `errorCategory` is a string rather than the code union because
 * the refresh job adds `malformed_feed`, and rows written before a code was
 * renamed must still read as something.
 */
export type FeedFailureInput = {
  errorCategory: string | null;
  httpStatus: number | null;
  /** The server's verdict. Copy never re-derives it from the category. */
  permanent: boolean;
  /** `feed.retry_at`: null means no automatic check is coming. */
  nextRetryAt: Date | string | null;
  now?: Date;
};

export type FeedFailureDescription = {
  kind: "temporary" | "permanent";
  /** A short name for the failure, e.g. "Timed out". */
  label: string;
  /** One sentence on what happened. */
  detail: string;
  /** One sentence on what Feedline will do, which must be true. */
  next: string;
};

function withStatus(label: string, status: number | null) {
  return status === null ? label : `${label} (${status})`;
}

function describeCause(
  category: string | null,
  status: number | null,
): { label: string; detail: string } {
  switch (category) {
    case "timeout":
      return { label: "Timed out", detail: "The feed didn't answer in time." };
    case "network":
      return {
        label: "Couldn't connect",
        detail: "Feedline couldn't reach the feed's server.",
      };
    case "not_found":
      return status === 410
        ? {
            label: "Gone (410)",
            detail: "The publisher says this feed has been removed.",
          }
        : {
            label: "Not found (404)",
            detail:
              "The feed's address returned 404 Not Found. It may have moved or shut down.",
          };
    case "server_error":
      return {
        label: withStatus("Server error", status),
        detail: "The feed's server reported an error on its side.",
      };
    case "http_status":
      // An upstream 429 lands here: `rate_limited` is reserved for our own
      // gateway turning a fetch away.
      if (status === 429) {
        return {
          label: "Rate limited (429)",
          detail: "The publisher asked Feedline to slow down.",
        };
      }
      if (status === 401 || status === 403) {
        return {
          label: withStatus("Access denied", status),
          detail: "The publisher is refusing Feedline's requests.",
        };
      }
      return {
        label:
          status === null
            ? "Unexpected response"
            : `Unexpected response (HTTP ${status})`,
        detail: "The feed answered with a response Feedline couldn't use.",
      };
    case "rate_limited":
      return {
        label: "Feedline was busy",
        detail: "Feedline had too many feeds in flight to check this one.",
      };
    case "malformed_feed":
      return {
        label: "Unreadable feed",
        detail:
          "The feed sent something Feedline couldn't read as RSS or Atom.",
      };
    case "blocked_address":
      return {
        label: "Blocked address",
        detail:
          "The feed points to a private or local network address, which Feedline doesn't fetch.",
      };
    case "invalid_url":
      return {
        label: "Invalid address",
        detail: "The feed's address isn't a valid web address.",
      };
    case "redirect_policy":
      return {
        label: "Unsafe redirect",
        detail: "The feed redirected somewhere Feedline won't follow.",
      };
    case "redirect_limit":
      return {
        label: "Too many redirects",
        detail: "The feed redirected too many times without arriving anywhere.",
      };
    case "response_too_large":
      return {
        label: "Too large",
        detail: "The feed is larger than Feedline's size limit.",
      };
    default:
      // A feed can be in error with no failing attempt left to name.
      return {
        label: "Couldn't refresh",
        detail: "The last check of this feed failed.",
      };
  }
}

const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function fromNow(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return relativeTime.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return relativeTime.format(hours, "hour");
  return relativeTime.format(Math.round(hours / 24), "day");
}

function describeNext(input: FeedFailureInput): string {
  // A reader on manual only gets no automatic retry, and neither does anyone
  // whose feed nobody has put on a schedule. Saying otherwise is the one
  // sentence here that would send them away when they should act.
  if (input.nextRetryAt === null) {
    return "Automatic checks are off for this feed. Refresh to try again.";
  }
  const now = input.now ?? new Date();
  const ms = new Date(input.nextRetryAt).getTime() - now.getTime();
  if (ms <= 0) return "Feedline will try again shortly.";
  return input.permanent
    ? `Feedline will check again ${fromNow(ms)}, in case it comes back.`
    : `Feedline will try again ${fromNow(ms)}.`;
}

export function describeFeedFailure(
  input: FeedFailureInput,
): FeedFailureDescription {
  return {
    kind: input.permanent ? "permanent" : "temporary",
    ...describeCause(input.errorCategory, input.httpStatus),
    next: describeNext(input),
  };
}
