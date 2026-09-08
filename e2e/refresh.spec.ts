import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

/**
 * Refresh is stubbed at the tRPC boundary so these specs are about the reader's
 * side of it — progress, announcements, the banner, and what survives a refresh
 * — rather than about reaching real publishers.
 */

const feedIds = Array.from(
  { length: 6 },
  (_, index) => `00000000-0000-4000-8000-00000000000${index + 1}`,
);

type MockState = {
  /** What each refresh chunk answers with, keyed by feed id. */
  outcome: (feedId: string) => Record<string, unknown>;
  newItemCount: number;
  refreshInterval: number;
  /** Every `since` the client has asked about, in order. */
  markers: string[];
  refreshRequests: string[][];
  /** Hands out a fresh, strictly increasing server marker per response. */
  tick: number;
};

function subscription(feedId: string, title: string) {
  return {
    id: `subscription-${feedId}`,
    feedId,
    title,
    description: null,
    canonicalUrl: `https://example.test/${title}.xml`,
    siteUrl: null,
    iconUrl: null,
    categoryId: null,
    customTitle: null,
    health: "active",
    lastSuccessfulFetchAt: "2026-09-07T12:00:00.000Z",
    likelyPermanentFailureAt: null,
    failureCount: 0,
    errorCategory: null,
  };
}

const items = [
  {
    id: "11111111-0000-4000-8000-000000000001",
    feedId: feedIds[0],
    title: "An article that was already here",
    summary: "Unchanged by anything a refresh does.",
    itemUrl: "https://example.test/article",
    publishedAt: "2026-09-07T10:00:00.000Z",
    receivedAt: "2026-09-07T10:00:00.000Z",
    sourceTitle: "Feed One",
    iconUrl: null,
    hasContent: false,
    isRead: false,
    isBookmarked: false,
  },
];

async function mockRefreshRoutes(page: Page, state: MockState) {
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-refresh",
          userId: "user-refresh",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-refresh",
          name: "Refresh User",
          email: "refresh@example.com",
          emailVerified: true,
          isAnonymous: false,
        },
      }),
    });
  });

  await page.route("**/trpc/**", async (route) => {
    const url = new URL(route.request().url());
    const procedures = url.pathname.split("/trpc/")[1]?.split(",") ?? [];
    const rawInput =
      route.request().method() === "POST"
        ? route.request().postData()
        : url.searchParams.get("input");
    const input = rawInput
      ? (JSON.parse(rawInput) as Record<string, unknown>)
      : {};

    const responses = procedures.map((procedure, index) => {
      const entry = (input[String(index)] ?? {}) as Record<string, unknown>;

      if (procedure === "ingestion.refresh") {
        const requested = entry.feedIds as string[];
        state.refreshRequests.push(requested);
        return {
          result: { data: { results: requested.map(state.outcome) } },
        };
      }
      if (procedure === "ingestion.refreshStatus") {
        if (typeof entry.since === "string") state.markers.push(entry.since);
        state.tick += 1;
        return {
          result: {
            data: {
              feedIds,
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
      if (procedure === "ingestion.items") {
        return {
          result: {
            data: {
              items,
              nextCursor: null,
              itemCount: items.length,
              unreadCount: items.length,
            },
          },
        };
      }
      if (procedure === "ingestion.subscriptions") {
        return {
          result: {
            data: feedIds.map((feedId, position) =>
              subscription(feedId, `Feed ${position + 1}`),
            ),
          },
        };
      }
      if (procedure === "ingestion.health") {
        return { result: { data: { counts: [] } } };
      }
      if (procedure === "ingestion.navigation") {
        return {
          result: {
            data: {
              categories: [],
              uncategorized: {
                itemCount: items.length,
                unreadCount: items.length,
                feeds: feedIds.map((feedId, position) => ({
                  subscriptionId: `subscription-${feedId}`,
                  feedId,
                  title: `Feed ${position + 1}`,
                  itemCount: 1,
                  unreadCount: 1,
                })),
              },
              total: { itemCount: items.length, unreadCount: items.length },
              saved: { count: 0 },
            },
          },
        };
      }
      if (procedure === "preferences.get") {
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
      }
      return { result: { data: null } };
    });

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(responses),
    });
  });
}

function createState(overrides: Partial<MockState> = {}): MockState {
  return {
    outcome: (feedId) => ({ feedId, outcome: "updated", newItemCount: 2 }),
    newItemCount: 0,
    refreshInterval: 1800,
    markers: [],
    refreshRequests: [],
    tick: 0,
    ...overrides,
  };
}

test.describe("manual refresh", () => {
  test("sends feeds in chunks and announces what came back", async ({
    page,
  }) => {
    const state = createState();
    await mockRefreshRoutes(page, state);
    await page.goto("/dashboard");

    await page.getByRole("button", { name: "Refresh All Items" }).click();

    await expect(
      page.getByRole("status").filter({
        hasText: "Checked 6 feeds. 12 new articles.",
      }),
    ).toBeVisible();
    // Six feeds, four at a time.
    expect(state.refreshRequests).toEqual([
      feedIds.slice(0, 4),
      feedIds.slice(4),
    ]);
  });

  test("reports a refresh another run already holds instead of claiming one", async ({
    page,
  }) => {
    const state = createState({
      outcome: (feedId) => ({ feedId, outcome: "in_progress" }),
    });
    await mockRefreshRoutes(page, state);
    await page.goto("/dashboard");

    await page.getByRole("button", { name: "Refresh All Items" }).click();

    await expect(
      page.getByRole("status").filter({
        hasText: "These feeds are already refreshing.",
      }),
    ).toBeVisible();
  });

  test("keeps the reader's place while feeds are being checked", async ({
    page,
  }) => {
    const state = createState();
    await mockRefreshRoutes(page, state);
    await page.goto("/dashboard");

    const article = page.getByRole("link", {
      name: "An article that was already here",
    });
    await expect(article).toBeVisible();

    await page.getByRole("button", { name: "Refresh All Items" }).click();
    // Browsing continues: the list is readable and navigation still works.
    await expect(article).toBeVisible();
    await page.getByRole("link", { name: "Feeds", exact: true }).click();

    await expect(
      page.getByRole("heading", { level: 1, name: "Feeds", exact: true }),
    ).toBeVisible();
  });

  test("names a failing feed's reason rather than a code", async ({ page }) => {
    const state = createState({
      outcome: (feedId) => ({
        feedId,
        outcome: "failed",
        errorCategory: "not_found",
        permanent: true,
      }),
    });
    await mockRefreshRoutes(page, state);
    await page.goto("/feeds");

    await page.getByRole("button", { name: "Refresh Feed 1" }).click();

    await expect(
      page.getByRole("alert").filter({
        hasText:
          "Feed 1: Permanent 404 failure. This feed may no longer be available.",
      }),
    ).toBeVisible();
  });

  // subscriptionError drives aria-invalid on the add-feed URL input, so a
  // refresh failure must never be reported through it.
  test("does not blame the add-feed field for a refresh failure", async ({
    page,
  }) => {
    const state = createState({
      outcome: (feedId) => ({
        feedId,
        outcome: "failed",
        errorCategory: "timeout",
        permanent: false,
      }),
    });
    await mockRefreshRoutes(page, state);
    await page.goto("/feeds");

    await page.getByRole("button", { name: "Refresh Feed 1" }).click();
    await expect(page.getByRole("alert")).toContainText("Feed 1:");

    await expect(page.getByLabel("Feed URL")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  test("refreshes one feed from the feed list", async ({ page }) => {
    const state = createState();
    await mockRefreshRoutes(page, state);
    await page.goto("/feeds");

    await page.getByRole("button", { name: "Refresh Feed 2" }).click();

    await expect(
      page.getByRole("status").filter({ hasText: "Feed 2: 2 new articles." }),
    ).toBeVisible();
    expect(state.refreshRequests).toEqual([[feedIds[1]]]);
  });
});

test.describe("new items", () => {
  test("waits to be asked before changing the list", async ({ page }) => {
    const state = createState({ newItemCount: 3 });
    await mockRefreshRoutes(page, state);
    await page.goto("/dashboard");

    const banner = page.getByRole("status").filter({
      hasText: "3 new articles",
    });
    await expect(banner).toBeVisible();
    const firstMarker = state.markers[0];

    state.newItemCount = 0;
    await banner.getByRole("button", { name: "Show" }).click();

    // Taking the articles moves the marker, so they are counted exactly once.
    // Waiting on the request rather than the repaint keeps this off the clock.
    await expect.poll(() => state.markers.at(-1)).not.toBe(firstMarker);
    expect(firstMarker).toBeTruthy();
    expect(new Date(state.markers.at(-1) ?? 0).getTime()).toBeGreaterThan(
      new Date(firstMarker ?? 0).getTime(),
    );
    await expect(banner).toBeHidden();
  });

  // The dashboard re-renders the same list when the scope changes, so a marker
  // left behind would offer articles the new scope has just loaded.
  test("starts counting again when the reader changes scope", async ({
    page,
  }) => {
    const state = createState({ newItemCount: 3 });
    await mockRefreshRoutes(page, state);
    await page.goto("/dashboard");
    await expect(
      page.getByRole("status").filter({ hasText: "3 new articles" }),
    ).toBeVisible();
    const beforeScopeChange = state.markers.at(-1);

    // Client-side navigation, so the list re-renders rather than remounting.
    await page.locator(`a[href*="feed=${feedIds[0]}"]`).first().click();

    await expect.poll(() => state.markers.at(-1)).not.toBe(beforeScopeChange);
    expect(new Date(state.markers.at(-1) ?? 0).getTime()).toBeGreaterThan(
      new Date(beforeScopeChange ?? 0).getTime(),
    );
  });

  // Resetting the marker returns to the no-marker query, which still holds the
  // answer it cached on arrival. Adopting that cached marker would put the
  // refresh's own articles behind a banner the reader never needed.
  test("takes a fresh marker after a refresh, not the cached one", async ({
    page,
  }) => {
    const state = createState();
    await mockRefreshRoutes(page, state);
    await page.goto("/dashboard");
    await expect.poll(() => state.markers.length).toBeGreaterThan(0);
    const beforeRefresh = state.markers.at(-1);

    await page.getByRole("button", { name: "Refresh All Items" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Checked 6 feeds" }),
    ).toBeVisible();

    await expect
      .poll(() =>
        state.markers.some(
          (marker) =>
            new Date(marker).getTime() > new Date(beforeRefresh ?? 0).getTime(),
        ),
      )
      .toBe(true);
  });

  test("says nothing when nothing has arrived", async ({ page }) => {
    await mockRefreshRoutes(page, createState());
    await page.goto("/dashboard");

    await expect(page.getByRole("button", { name: "Show" })).toHaveCount(0);
  });
});

test.describe("refresh interval", () => {
  test("offers every cadence the reader can choose", async ({ page }) => {
    await mockRefreshRoutes(page, createState({ refreshInterval: 900 }));
    await page.goto("/feeds");

    const select = page.getByLabel("Refresh interval");
    await expect(select).toHaveValue("900");
    await expect(select.getByRole("option")).toHaveText([
      "Manual only",
      "Every 15 minutes",
      "Every 30 minutes",
      "Every hour",
    ]);
  });

  test("does not poll when the reader chose manual only", async ({ page }) => {
    const state = createState({ refreshInterval: 0 });
    await mockRefreshRoutes(page, state);
    await page.clock.install();
    await page.goto("/dashboard");

    await expect(
      page.getByRole("button", { name: "Refresh All Items" }),
    ).toBeEnabled();
    const asked = state.markers.length;

    await page.clock.fastForward(60 * 60 * 1000);

    expect(state.markers.length).toBe(asked);
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("carries progress in text, not in a spinning icon", async ({ page }) => {
    const state = createState();
    // Hold the chunks open so progress is observable.
    await mockRefreshRoutes(page, state);
    await page.route("**/trpc/ingestion.refresh**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.fallback();
    });
    await page.goto("/dashboard");

    await page.getByRole("button", { name: "Refresh All Items" }).click();

    const progress = page.getByRole("progressbar");
    await expect(progress).toBeVisible();
    await expect(progress).toHaveAccessibleName(/Checked \d of 6 feeds/);
    await expect(
      page.getByRole("button", { name: "Refresh All Items" }),
    ).toHaveAttribute("aria-busy", "true");
  });
});
