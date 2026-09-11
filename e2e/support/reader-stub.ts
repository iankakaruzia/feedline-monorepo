import type { Page, Route } from "@playwright/test";

/**
 * A signed-in reader whose server is stubbed at the tRPC boundary, so a spec
 * can describe the reader's side of refresh and feed health — progress,
 * announcements, what stays on screen — without reaching real publishers.
 *
 * It answers both link shapes the client uses: batched calls arrive as one
 * request naming several procedures, and `ingestion.refresh` arrives on its
 * own, unbatched, so concurrent refreshes do not share a response.
 */

export type StubFeed = {
  feedId: string;
  title: string;
  health?: "active" | "stale" | "error";
  errorCategory?: string | null;
  httpStatus?: number | null;
  permanent?: boolean;
  nextRetryAt?: string | null;
  lastCheckedAt?: string;
  lastSuccessfulFetchAt?: string | null;
};

export type ReaderStub = {
  feeds: StubFeed[];
  /** What refreshing a feed answers with; may wait to hold a request open. */
  outcome: (
    feedId: string,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  newItemCount: number;
  refreshInterval: number;
  /** When set, `ingestion.health` fails instead of answering. */
  healthFails: boolean;
  /** Every `since` the client has asked about, in order. */
  markers: string[];
  /** Every refresh request's feed ids, in the order they arrived. */
  refreshRequests: string[][];
  healthRequests: number;
  /** Hands out a fresh, strictly increasing server marker per response. */
  tick: number;
};

const stubItems = [
  {
    id: "11111111-0000-4000-8000-000000000001",
    feedId: "00000000-0000-4000-8000-000000000001",
    title: "An article that was already here",
    summary: "Unchanged by anything a refresh does.",
    itemUrl: "https://example.test/article",
    publishedAt: "2026-09-07T10:00:00.000Z",
    receivedAt: "2026-09-07T10:00:00.000Z",
    sourceTitle: "Feed 1",
    iconUrl: null,
    hasContent: false,
    isRead: false,
    isBookmarked: false,
  },
];

export function stubFeedId(position: number) {
  return `00000000-0000-4000-8000-${String(position).padStart(12, "0")}`;
}

export function createReaderStub(
  overrides: Partial<ReaderStub> = {},
): ReaderStub {
  return {
    feeds: Array.from({ length: 6 }, (_, index) => ({
      feedId: stubFeedId(index + 1),
      title: `Feed ${index + 1}`,
    })),
    outcome: (feedId) => ({ feedId, outcome: "updated", newItemCount: 2 }),
    newItemCount: 0,
    refreshInterval: 1800,
    healthFails: false,
    markers: [],
    refreshRequests: [],
    healthRequests: 0,
    tick: 0,
    ...overrides,
  };
}

const DEFAULT_CHECK = "2026-09-07T12:00:00.000Z";

function subscriptionRow(feed: StubFeed) {
  const health = feed.health ?? "active";
  return {
    id: `subscription-${feed.feedId}`,
    feedId: feed.feedId,
    title: feed.title,
    description: null,
    canonicalUrl: `https://example.test/${encodeURIComponent(feed.title)}.xml`,
    siteUrl: null,
    iconUrl: null,
    categoryId: null,
    customTitle: null,
    health,
    lastCheckedAt: feed.lastCheckedAt ?? DEFAULT_CHECK,
    lastSuccessfulFetchAt:
      feed.lastSuccessfulFetchAt === undefined
        ? "2026-09-07T12:00:00.000Z"
        : feed.lastSuccessfulFetchAt,
    likelyPermanentFailureAt: feed.permanent
      ? "2026-09-07T12:00:00.000Z"
      : null,
    failureCount: health === "error" ? 1 : 0,
    nextRetryAt: feed.nextRetryAt ?? null,
    errorCategory: feed.errorCategory ?? null,
    httpStatus: feed.httpStatus ?? null,
  };
}

function healthSummary(feeds: StubFeed[]) {
  const counts = { active: 0, stale: 0, error: 0 };
  const failing = { temporary: 0, permanent: 0 };
  for (const feed of feeds) {
    const health = feed.health ?? "active";
    counts[health] += 1;
    if (health === "error")
      failing[feed.permanent ? "permanent" : "temporary"] += 1;
  }
  return {
    counts,
    failing,
    feeds: feeds.map((feed) => ({
      feedId: feed.feedId,
      health: feed.health ?? "active",
      permanent: (feed.health ?? "active") === "error" && !!feed.permanent,
      lastCheckedAt: feed.lastCheckedAt ?? DEFAULT_CHECK,
    })),
  };
}

const INTERNAL_ERROR = {
  error: {
    message: "Internal server error",
    code: -32603,
    data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 },
  },
};

async function answer(
  state: ReaderStub,
  procedure: string,
  entry: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  switch (procedure) {
    case "ingestion.refresh": {
      const requested = entry.feedIds as string[];
      state.refreshRequests.push(requested);
      const results = await Promise.all(requested.map(state.outcome));
      return { result: { data: { results } } };
    }
    case "ingestion.refreshStatus": {
      if (typeof entry.since === "string") state.markers.push(entry.since);
      state.tick += 1;
      return {
        result: {
          data: {
            feedIds: state.feeds.map((feed) => feed.feedId),
            lastUpdatedAt: "2026-09-07T12:00:00.000Z",
            // The marker is the server's to issue, never the browser's.
            asOf: new Date(
              Date.UTC(2026, 8, 7, 12, 0, state.tick),
            ).toISOString(),
            newItemCount: entry.since === undefined ? 0 : state.newItemCount,
          },
        },
      };
    }
    case "ingestion.items":
      return {
        result: {
          data: {
            items: stubItems,
            nextCursor: null,
            itemCount: stubItems.length,
            unreadCount: stubItems.length,
          },
        },
      };
    case "ingestion.subscriptions":
      return { result: { data: state.feeds.map(subscriptionRow) } };
    case "ingestion.health":
      state.healthRequests += 1;
      return state.healthFails
        ? INTERNAL_ERROR
        : { result: { data: healthSummary(state.feeds) } };
    case "ingestion.navigation":
      return {
        result: {
          data: {
            categories: [],
            uncategorized: {
              itemCount: stubItems.length,
              unreadCount: stubItems.length,
              feeds: state.feeds.map((feed) => ({
                subscriptionId: `subscription-${feed.feedId}`,
                feedId: feed.feedId,
                title: feed.title,
                customTitle: null,
                itemCount: 1,
                unreadCount: 1,
              })),
            },
            total: {
              itemCount: stubItems.length,
              unreadCount: stubItems.length,
            },
            saved: { count: 0 },
          },
        },
      };
    case "preferences.get":
      return {
        result: {
          data: {
            layout: "standard",
            refreshInterval: state.refreshInterval,
            timezone: "UTC",
            revision: 0,
            categories: [],
            onboardingCompletedAt: "2026-09-01T00:00:00.000Z",
          },
        },
      };
    default:
      return { result: { data: null } };
  }
}

export async function stubReader(page: Page, state: ReaderStub) {
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-reader",
          userId: "user-reader",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-reader",
          name: "Stub Reader",
          email: "reader@example.com",
          emailVerified: true,
          isAnonymous: false,
        },
      }),
    });
  });

  await page.route("**/trpc/**", async (route: Route) => {
    const url = new URL(route.request().url());
    const procedures = url.pathname.split("/trpc/")[1]?.split(",") ?? [];
    const rawInput =
      route.request().method() === "POST"
        ? route.request().postData()
        : url.searchParams.get("input");
    const input = rawInput
      ? (JSON.parse(rawInput) as Record<string, unknown>)
      : {};

    if (url.searchParams.get("batch") !== "1") {
      const [procedure = ""] = procedures;
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(await answer(state, procedure, input)),
      });
      return;
    }

    const responses = await Promise.all(
      procedures.map((procedure, index) =>
        answer(
          state,
          procedure,
          (input[String(index)] ?? {}) as Record<string, unknown>,
        ),
      ),
    );
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(responses),
    });
  });
}
