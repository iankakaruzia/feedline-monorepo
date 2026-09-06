import type { OpmlEntry } from "@feedline-monorepo/feed-ingestion";

import { SubscriptionError, type SubscriptionResult } from "./subscriptions";

export type OpmlPreviewStatus =
  | "new"
  | "duplicate-in-file"
  | "already-subscribed";

export type OpmlPreviewEntry = OpmlEntry & { status: OpmlPreviewStatus };

export type OpmlPreviewGroup = {
  categoryName: string | null;
  entries: OpmlPreviewEntry[];
};

export type OpmlPreviewSummary = {
  totalEntries: number;
  uniqueEntries: number;
  alreadySubscribed: number;
  duplicatesInFile: number;
  invalidUrlCount: number;
};

/**
 * Labels every parsed outline against the owner's existing feeds and against
 * earlier outlines in the same file, then groups the result for display.
 * The first occurrence of a URL stays importable; later ones are duplicates.
 */
export function classifyOpmlEntries(input: {
  entries: OpmlEntry[];
  invalidUrlCount: number;
  subscribedCanonicalUrls: Iterable<string>;
}): { groups: OpmlPreviewGroup[]; summary: OpmlPreviewSummary } {
  const subscribed = new Set(input.subscribedCanonicalUrls);
  const seen = new Set<string>();
  const groups = new Map<string | null, OpmlPreviewEntry[]>();

  let alreadySubscribed = 0;
  let duplicatesInFile = 0;

  for (const entry of input.entries) {
    const isRepeat = seen.has(entry.canonicalUrl);
    seen.add(entry.canonicalUrl);

    const status: OpmlPreviewStatus = isRepeat
      ? "duplicate-in-file"
      : subscribed.has(entry.canonicalUrl)
        ? "already-subscribed"
        : "new";

    if (status === "duplicate-in-file") duplicatesInFile += 1;
    if (status === "already-subscribed") alreadySubscribed += 1;

    const group = groups.get(entry.categoryName);
    if (group) {
      group.push({ ...entry, status });
    } else {
      groups.set(entry.categoryName, [{ ...entry, status }]);
    }
  }

  const uncategorized = groups.get(null);
  groups.delete(null);

  return {
    groups: [
      ...Array.from(groups, ([categoryName, entries]) => ({
        categoryName,
        entries,
      })),
      ...(uncategorized
        ? [{ categoryName: null, entries: uncategorized }]
        : []),
    ],
    summary: {
      totalEntries: input.entries.length,
      uniqueEntries: seen.size,
      alreadySubscribed,
      duplicatesInFile,
      invalidUrlCount: input.invalidUrlCount,
    },
  };
}

export type OpmlImportEntry = {
  feedUrl: string;
  categoryId: string | null;
};

export type OpmlImportOutcome =
  | { feedUrl: string; status: "added"; title: string; feedId: string }
  | { feedUrl: string; status: "duplicate" }
  | { feedUrl: string; status: "failed"; code: string; message: string }
  | { feedUrl: string; status: "rate-limited" };

/**
 * The feed gateway refuses rather than queues once its global or per-origin
 * slots are taken, so imports run through a small pool that never puts two
 * feeds from one origin in flight together, and retries a refusal once.
 */
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_RETRY_DELAY_MS = 750;

export async function runOpmlImport(input: {
  entries: readonly OpmlImportEntry[];
  subscribe: (entry: OpmlImportEntry) => Promise<SubscriptionResult>;
  concurrency?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<OpmlImportOutcome[]> {
  const sleep =
    input.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const retryDelayMs = input.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;

  // Entries sharing an origin become one sequential queue; the pool then walks
  // the queues, so per-origin order is preserved and origins never collide.
  const queues = new Map<string, number[]>();
  input.entries.forEach((entry, index) => {
    const key = originOf(entry.feedUrl);
    const queue = queues.get(key);
    if (queue) queue.push(index);
    else queues.set(key, [index]);
  });

  const pending = Array.from(queues.values());
  const outcomes = new Array<OpmlImportOutcome>(input.entries.length);
  const workers = Math.max(
    1,
    Math.min(input.concurrency ?? DEFAULT_CONCURRENCY, pending.length),
  );

  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (;;) {
        const queue = pending.shift();
        if (!queue) return;
        for (const index of queue) {
          const entry = input.entries[index];
          if (!entry) continue;
          outcomes[index] = await importOne(entry);
        }
      }
    }),
  );

  return outcomes;

  async function importOne(entry: OpmlImportEntry): Promise<OpmlImportOutcome> {
    try {
      return toOutcome(entry.feedUrl, await input.subscribe(entry));
    } catch (error) {
      if (!isRateLimited(error)) return toFailure(entry.feedUrl, error);
      await sleep(retryDelayMs);
      try {
        return toOutcome(entry.feedUrl, await input.subscribe(entry));
      } catch (retryError) {
        return isRateLimited(retryError)
          ? { feedUrl: entry.feedUrl, status: "rate-limited" }
          : toFailure(entry.feedUrl, retryError);
      }
    }
  }
}

function toOutcome(
  feedUrl: string,
  result: SubscriptionResult,
): OpmlImportOutcome {
  return result.status === "added"
    ? { feedUrl, status: "added", title: result.title, feedId: result.feedId }
    : { feedUrl, status: "duplicate" };
}

function toFailure(feedUrl: string, error: unknown): OpmlImportOutcome {
  return error instanceof SubscriptionError
    ? { feedUrl, status: "failed", code: error.code, message: error.message }
    : {
        feedUrl,
        status: "failed",
        code: "import_failed",
        message: "The feed could not be imported.",
      };
}

function isRateLimited(error: unknown): boolean {
  return error instanceof SubscriptionError && error.code === "rate_limited";
}

function originOf(feedUrl: string): string {
  try {
    return new URL(feedUrl).origin;
  } catch {
    return feedUrl;
  }
}
