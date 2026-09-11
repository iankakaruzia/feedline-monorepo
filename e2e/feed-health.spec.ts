import { expect, test } from "@playwright/test";

import {
  createReaderStub,
  type StubFeed,
  stubFeedId,
  stubReader,
} from "./support/reader-stub";

/**
 * Feed health from the reader's side: what a failure is called, where it
 * shows, what stays readable, and what is announced — against a stubbed
 * server, so every failure can be produced on demand.
 */

function fromNow(minutes: number) {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function mixedLibrary(): StubFeed[] {
  return [
    { feedId: stubFeedId(1), title: "CSS-Tricks" },
    {
      feedId: stubFeedId(2),
      title: "Smashing Magazine",
      health: "error",
      errorCategory: "timeout",
      nextRetryAt: fromNow(20),
    },
    {
      feedId: stubFeedId(3),
      title: "Defunct Blog",
      health: "error",
      errorCategory: "not_found",
      httpStatus: 404,
      permanent: true,
      nextRetryAt: fromNow(24 * 60 - 1),
    },
    {
      feedId: stubFeedId(4),
      title: "A List Apart",
      health: "stale",
      lastSuccessfulFetchAt: "2026-07-01T09:00:00.000Z",
    },
  ];
}

const announcedChange = /recovered|couldn't be refreshed\./;

test.describe("a library with failing feeds", () => {
  test("summarises health in the sidebar and on the feeds page", async ({
    page,
  }) => {
    await stubReader(page, createReaderStub({ feeds: mixedLibrary() }));
    await page.goto("/dashboard");

    const sidebar = page.getByRole("navigation", { name: "Application" });
    await expect(
      sidebar.getByRole("link", {
        name: /Smashing Magazine \(couldn't be refreshed\)/,
      }),
    ).toBeVisible();
    // Quiet is not broken: a stale feed gets no marker.
    await expect(
      sidebar.getByRole("link", { name: /^A List Apart/ }),
    ).not.toHaveAccessibleName(/couldn't be refreshed/);

    await sidebar.getByRole("link", { name: "2 feeds need attention" }).click();

    await expect(page).toHaveURL(/\/feeds#feed-health$/);
    const summary = page.getByRole("region", { name: "Feed health" });
    await expect(summary).toContainText("1 active");
    await expect(summary).toContainText("1 stale");
    await expect(summary).toContainText("2 error");
    await expect(summary).toContainText("1 temporary · 1 permanent");

    await expect(
      page.getByText(
        "The feed didn't answer in time. Feedline will try again in 20 minutes.",
      ),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Feedline will check again tomorrow, in case it comes back.",
      ),
    ).toBeVisible();
    await expect(page.getByText("Temporary", { exact: true })).toBeVisible();
    await expect(page.getByText("Permanent", { exact: true })).toBeVisible();
  });

  test("names each kind of failure in plain language", async ({ page }) => {
    const failures: Array<[string, number | null, string]> = [
      ["network", null, "Couldn't connect."],
      ["server_error", 503, "Server error (503)."],
      ["http_status", 429, "Rate limited (429)."],
      ["http_status", 403, "Access denied (403)."],
      ["malformed_feed", 200, "Unreadable feed."],
      ["blocked_address", null, "Blocked address."],
    ];
    await stubReader(
      page,
      createReaderStub({
        feeds: failures.map(([errorCategory, httpStatus], index) => ({
          feedId: stubFeedId(index + 1),
          title: `Failing ${index + 1}`,
          health: "error",
          errorCategory,
          httpStatus,
        })),
      }),
    );
    await page.goto("/feeds");

    for (const [, , label] of failures) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    }
    // Nobody scheduled these feeds, so nothing promises a retry.
    await expect(
      page.getByText("Automatic checks are off for this feed.", {
        exact: false,
      }),
    ).toHaveCount(failures.length);
  });

  test("keeps saying what a permanent failure means after another try", async ({
    page,
  }) => {
    const state = createReaderStub({
      feeds: mixedLibrary(),
      outcome: (feedId) => ({
        feedId,
        outcome: "failed",
        errorCategory: "not_found",
        httpStatus: 404,
        permanent: true,
        retryAt: fromNow(24 * 60 - 1),
      }),
    });
    await stubReader(page, state);
    await page.goto("/feeds");

    await page.getByRole("button", { name: "Refresh Defunct Blog" }).click();

    await expect(
      page.getByRole("alert").filter({
        hasText:
          "Defunct Blog: Not found (404). The feed's address returned 404 Not Found. It may have moved or shut down. Feedline will check again tomorrow, in case it comes back.",
      }),
    ).toBeVisible();
  });
});

test.describe("a failing feed's own list", () => {
  test("explains the failure above the articles it still has, and retries", async ({
    page,
  }) => {
    const feeds: StubFeed[] = [
      {
        feedId: stubFeedId(1),
        title: "Feed 1",
        health: "error",
        errorCategory: "timeout",
        nextRetryAt: fromNow(20),
      },
    ];
    const state = createReaderStub({ feeds });
    await stubReader(page, state);
    await page.goto(`/dashboard?feed=${stubFeedId(1)}`);

    const notice = page.getByRole("complementary", { name: "Feed 1 status" });
    await expect(notice).toContainText("Couldn't refresh this feed: Timed out");
    await expect(notice).toContainText(
      "The articles below are from the last successful check",
    );
    await expect(
      page.getByRole("link", { name: "An article that was already here" }),
    ).toBeVisible();

    // The feed comes back on the reader's own retry.
    feeds[0] = { feedId: stubFeedId(1), title: "Feed 1" };
    await notice.getByRole("button", { name: "Try again Feed 1" }).click();

    await expect(
      page.getByRole("status").filter({ hasText: "Feed 1: 2 new articles." }),
    ).toBeVisible();
    await expect(notice).toHaveCount(0);
    // The retry already said what happened; the background watcher does not
    // say it again.
    await expect(
      page.getByRole("status").filter({ hasText: announcedChange }),
    ).toHaveCount(0);
  });

  test("tells a quiet feed apart from a broken one", async ({ page }) => {
    await stubReader(
      page,
      createReaderStub({
        feeds: [
          {
            feedId: stubFeedId(1),
            title: "Feed 1",
            health: "stale",
            lastSuccessfulFetchAt: "2026-07-01T09:00:00.000Z",
          },
        ],
      }),
    );
    await page.goto(`/dashboard?feed=${stubFeedId(1)}`);

    const notice = page.getByRole("complementary", { name: "Feed 1 status" });
    await expect(notice).toContainText("No new articles since");
    await expect(notice).toContainText("It may just publish rarely.");
    await expect(
      notice.getByRole("button", { name: "Check now Feed 1" }),
    ).toBeVisible();
  });
});

test.describe("failure isolation", () => {
  test("a slow feed holds one request, not the feeds behind it", async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const slow = new Promise<void>((settle) => {
      release = settle;
    });
    const state = createReaderStub({
      outcome: async (feedId) => {
        if (feedId === stubFeedId(1)) await slow;
        return { feedId, outcome: "unchanged" };
      },
    });
    await stubReader(page, state);
    await page.goto("/dashboard");

    await page.getByRole("button", { name: "Refresh All Items" }).click();

    await expect(page.getByRole("progressbar")).toHaveAccessibleName(
      "Checked 5 of 6 feeds",
    );
    release();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Checked 6 feeds. Nothing new." }),
    ).toBeVisible();
  });
});

test.describe("background changes", () => {
  test("announces a recovery once, and never the first answer", async ({
    page,
  }) => {
    const feeds = mixedLibrary();
    const state = createReaderStub({ feeds, refreshInterval: 900 });
    await stubReader(page, state);
    await page.clock.install();
    await page.goto("/dashboard");

    const sidebar = page.getByRole("navigation", { name: "Application" });
    await expect(
      sidebar.getByRole("link", { name: "2 feeds need attention" }),
    ).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: announcedChange }),
    ).toHaveCount(0);

    feeds[1] = { feedId: stubFeedId(2), title: "Smashing Magazine" };
    await page.clock.fastForward(15 * 60 * 1000);

    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Smashing Magazine recovered." }),
    ).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "1 feed needs attention" }),
    ).toBeVisible();
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  });

  // It never leaves `error`, so nothing is announced, but the reason and the
  // retry time on screen are the new ones.
  test("keeps a failing feed's reason current when it fails again differently", async ({
    page,
  }) => {
    const feeds = mixedLibrary();
    const state = createReaderStub({ feeds, refreshInterval: 900 });
    await stubReader(page, state);
    await page.clock.install();
    await page.goto("/feeds");
    await expect(page.getByText("Timed out.", { exact: true })).toBeVisible();

    feeds[1] = {
      ...feeds[1],
      feedId: stubFeedId(2),
      title: "Smashing Magazine",
      errorCategory: "server_error",
      httpStatus: 503,
      lastCheckedAt: "2026-09-07T12:30:00.000Z",
    };
    await page.clock.fastForward(15 * 60 * 1000);

    await expect(
      page.getByText("Server error (503).", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Timed out.", { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole("status").filter({ hasText: announcedChange }),
    ).toHaveCount(0);
  });
});

test.describe("an offline reader", () => {
  test("is told what still works, and refresh waits for the connection", async ({
    page,
    context,
  }) => {
    const state = createReaderStub();
    await stubReader(page, state);
    await page.goto("/dashboard");
    const refresh = page.getByRole("button", { name: "Refresh All Items" });
    await expect(refresh).toBeEnabled();

    await context.setOffline(true);

    await expect(
      page.getByRole("status").filter({ hasText: "You're offline." }),
    ).toBeVisible();
    await expect(refresh).toBeDisabled();
    await expect(refresh).toHaveAccessibleDescription(/You're offline/);
    // Still reachable, so the reason is too — and pressing it asks nothing.
    await refresh.focus();
    await expect(refresh).toBeFocused();
    await page.keyboard.press("Enter");
    expect(state.refreshRequests).toEqual([]);
    await expect(
      page.getByRole("link", { name: "An article that was already here" }),
    ).toBeVisible();

    await context.setOffline(false);

    await expect(
      page.getByRole("status").filter({ hasText: "Back online." }),
    ).toBeVisible();
    await expect(refresh).toBeEnabled();
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  });
});

test.describe("health that never loads", () => {
  test("says so once, with a retry outside the alert", async ({ page }) => {
    test.slow();
    await stubReader(page, createReaderStub({ healthFails: true }));
    await page.goto("/feeds");

    // The query client retries with backoff before it surfaces the failure.
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Unable to load feed health." }),
    ).toBeVisible({ timeout: 30_000 });
    const retry = page
      .getByRole("region", { name: "Feed health" })
      .getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    expect(
      await retry.evaluate(
        (element) =>
          element.closest('[role="alert"]') === null &&
          element.closest("[aria-live]") === null,
      ),
    ).toBe(true);
    const retryBox = await retry.boundingBox();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(retryBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  });
});
