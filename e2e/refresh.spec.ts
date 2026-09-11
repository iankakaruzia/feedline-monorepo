import { expect, test } from "@playwright/test";

import {
  createReaderStub,
  stubFeedId,
  stubReader,
} from "./support/reader-stub";

/**
 * Refresh is stubbed at the tRPC boundary so these specs are about the reader's
 * side of it — progress, announcements, the banner, and what survives a refresh
 * — rather than about reaching real publishers.
 */

const feedIds = Array.from({ length: 6 }, (_, index) => stubFeedId(index + 1));

test.describe("manual refresh", () => {
  test("asks about each feed and announces what came back", async ({
    page,
  }) => {
    const state = createReaderStub();
    await stubReader(page, state);
    await page.goto("/dashboard");

    await page.getByRole("button", { name: "Refresh All Items" }).click();

    await expect(
      page.getByRole("status").filter({
        hasText: "Checked 6 feeds. 12 new articles.",
      }),
    ).toBeVisible();
    // One feed per request, so a slow one never holds the others back.
    expect(state.refreshRequests.map((request) => request.length)).toEqual([
      1, 1, 1, 1, 1, 1,
    ]);
    expect(state.refreshRequests.flat().sort()).toEqual(feedIds);
  });

  test("reports a refresh another run already holds instead of claiming one", async ({
    page,
  }) => {
    const state = createReaderStub({
      outcome: (feedId) => ({ feedId, outcome: "in_progress" }),
    });
    await stubReader(page, state);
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
    const state = createReaderStub();
    await stubReader(page, state);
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
    const state = createReaderStub({
      outcome: (feedId) => ({
        feedId,
        outcome: "failed",
        errorCategory: "not_found",
        httpStatus: 404,
        permanent: true,
        retryAt: null,
      }),
    });
    await stubReader(page, state);
    await page.goto("/feeds");

    await page.getByRole("button", { name: "Refresh Feed 1" }).click();

    await expect(
      page.getByRole("alert").filter({
        hasText:
          "Feed 1: Not found (404). The feed's address returned 404 Not Found. It may have moved or shut down. Automatic checks are off for this feed. Refresh to try again.",
      }),
    ).toBeVisible();
  });

  // subscriptionError drives aria-invalid on the add-feed URL input, so a
  // refresh failure must never be reported through it.
  test("does not blame the add-feed field for a refresh failure", async ({
    page,
  }) => {
    const state = createReaderStub({
      outcome: (feedId) => ({
        feedId,
        outcome: "failed",
        errorCategory: "timeout",
        httpStatus: null,
        permanent: false,
        retryAt: null,
      }),
    });
    await stubReader(page, state);
    await page.goto("/feeds");

    await page.getByRole("button", { name: "Refresh Feed 1" }).click();
    await expect(page.getByRole("alert")).toContainText("Feed 1:");

    await expect(page.getByLabel("Feed URL")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  test("refreshes one feed from the feed list", async ({ page }) => {
    const state = createReaderStub();
    await stubReader(page, state);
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
    const state = createReaderStub({ newItemCount: 3 });
    await stubReader(page, state);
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
    const state = createReaderStub({ newItemCount: 3 });
    await stubReader(page, state);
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
    const state = createReaderStub();
    await stubReader(page, state);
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
    await stubReader(page, createReaderStub());
    await page.goto("/dashboard");

    await expect(page.getByRole("button", { name: "Show" })).toHaveCount(0);
  });
});

test.describe("refresh interval", () => {
  test("offers every cadence the reader can choose", async ({ page }) => {
    await stubReader(page, createReaderStub({ refreshInterval: 900 }));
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
    const state = createReaderStub({ refreshInterval: 0 });
    await stubReader(page, state);
    await page.clock.install();
    await page.goto("/dashboard");

    await expect(
      page.getByRole("button", { name: "Refresh All Items" }),
    ).toBeEnabled();
    const asked = state.markers.length;
    const askedHealth = state.healthRequests;

    await page.clock.fastForward(60 * 60 * 1000);

    expect(state.markers.length).toBe(asked);
    expect(state.healthRequests).toBe(askedHealth);
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("carries progress in text, not in a spinning icon", async ({ page }) => {
    const state = createReaderStub({
      // Hold the requests open so progress is observable.
      outcome: async (feedId) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        return { feedId, outcome: "unchanged" };
      },
    });
    await stubReader(page, state);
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
