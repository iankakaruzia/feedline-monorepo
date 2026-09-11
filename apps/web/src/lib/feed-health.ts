export type FeedHealthState = "active" | "stale" | "error";

export type FeedHealthEntry = {
  feedId: string;
  health: FeedHealthState;
  permanent: boolean;
};

export type FeedHealthCounts = Record<FeedHealthState, number>;

function feeds(value: number) {
  return `${value} feed${value === 1 ? "" : "s"}`;
}

/** One or two feeds by name; more than that, or any unnamed, by count. */
function subject(feedIds: string[], titles: ReadonlyMap<string, string>) {
  const names = feedIds.map((feedId) => titles.get(feedId));
  if (names.length > 2 || names.some((name) => name === undefined)) {
    return feeds(names.length);
  }
  return names.join(" and ");
}

/**
 * The sentence to announce when feeds change state between two polls, or ""
 * when there is nothing worth interrupting a reader for.
 *
 * Only entering and leaving `error` counts. Going stale takes a month and asks
 * nothing of anyone. The first answer is a baseline, not news; a feed followed
 * or unfollowed in between has no before and after; and a feed the reader just
 * refreshed has already had its result announced.
 */
export function describeHealthTransitions(
  previous: readonly FeedHealthEntry[] | undefined,
  next: readonly FeedHealthEntry[],
  titles: ReadonlyMap<string, string>,
  acknowledged: ReadonlySet<string>,
): string {
  if (!previous) return "";
  const before = new Map(previous.map((entry) => [entry.feedId, entry.health]));
  const recovered: string[] = [];
  const failing: string[] = [];
  for (const { feedId, health } of next) {
    const was = before.get(feedId);
    if (was === undefined || acknowledged.has(feedId)) continue;
    if (was === "error" && health !== "error") recovered.push(feedId);
    if (was !== "error" && health === "error") failing.push(feedId);
  }
  const sentences: string[] = [];
  if (recovered.length > 0) {
    sentences.push(`${subject(recovered, titles)} recovered.`);
  }
  if (failing.length > 0) {
    sentences.push(`${subject(failing, titles)} couldn't be refreshed.`);
  }
  return sentences.join(" ");
}

/**
 * What moved between two polls, for deciding what to refetch. A change of
 * state moves unread counts and markers; a check alone can still move a
 * failing feed's reason and retry time without it ever leaving `error`.
 */
export function compareHealth(
  previous: readonly (FeedHealthEntry & { lastCheckedAt: string | null })[],
  next: readonly (FeedHealthEntry & { lastCheckedAt: string | null })[],
) {
  const before = new Map(previous.map((entry) => [entry.feedId, entry]));
  let stateChanged = false;
  let checked = false;
  for (const entry of next) {
    const was = before.get(entry.feedId);
    if (!was) continue;
    if (was.health !== entry.health || was.permanent !== entry.permanent) {
      stateChanged = true;
    }
    if (was.lastCheckedAt !== entry.lastCheckedAt) checked = true;
  }
  return { stateChanged, checked };
}

/**
 * The one line the sidebar shows about the whole library. Quiet feeds are
 * named as quiet — a feed that publishes twice a year is not a broken one.
 */
export function healthSummaryLine(
  counts: FeedHealthCounts,
): { tone: "attention" | "healthy"; text: string } | null {
  if (counts.error > 0) {
    return {
      tone: "attention",
      text: `${feeds(counts.error)} ${counts.error === 1 ? "needs" : "need"} attention`,
    };
  }
  if (counts.active === 0) {
    return counts.stale === 0
      ? null
      : { tone: "healthy", text: `${feeds(counts.stale)} quiet` };
  }
  const quiet = counts.stale > 0 ? `, ${counts.stale} quiet` : "";
  return { tone: "healthy", text: `${feeds(counts.active)} healthy${quiet}` };
}
