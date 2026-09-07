import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

type Options = {
  isGuest?: boolean;
  feedCount?: number;
  onboardingCompletedAt?: string | null;
  holdAdd?: boolean;
  failNavigation?: boolean;
  failEverything?: boolean;
};

function navigationSnapshot(feedCount: number) {
  const feeds = Array.from({ length: feedCount }, (_feed, index) => ({
    feedId: `feed-${index}`,
    subscriptionId: `subscription-${index}`,
    title: `Feed ${index}`,
    customTitle: null,
    unreadCount: 0,
  }));

  return {
    categories: [],
    uncategorized: { feeds, unreadCount: 0 },
    total: { unreadCount: 0 },
    saved: { count: 0 },
  };
}

async function mockOnboarding(page: Page, options: Options = {}) {
  // The server is the only thing that makes a skip stick across visits, so the
  // mock has to behave like one: completing onboarding changes what a later
  // preferences.get returns. A mock that always answered null would let a
  // client that never called the mutation pass.
  let completedAt = options.onboardingCompletedAt ?? null;

  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-onboarding",
          userId: "user-onboarding",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-onboarding",
          name: "New Reader",
          email: "new@example.com",
          emailVerified: true,
          isAnonymous: options.isGuest ?? false,
        },
      }),
    });
  });

  await page.route("**/trpc/**", async (route) => {
    const request = route.request();
    const procedures =
      new URL(request.url()).pathname.split("/trpc/")[1]?.split(",") ?? [];
    const body =
      request.method() === "POST" ? JSON.parse(request.postData() ?? "{}") : {};

    const responses = procedures.map((procedure, index) => {
      if (procedure === "preferences.get") {
        return {
          result: {
            data: {
              layout: "standard",
              refreshInterval: 1800,
              timezone: "UTC",
              revision: 0,
              onboardingCompletedAt: completedAt,
              categories: [],
            },
          },
        };
      }
      if (procedure === "ingestion.navigation") {
        // Procedures in one batch succeed or fail independently, so navigation
        // really can fail while the items query beside it returns.
        return options.failNavigation
          ? {
              error: {
                message: "Navigation unavailable",
                code: -32603,
                data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 },
              },
            }
          : { result: { data: navigationSnapshot(options.feedCount ?? 0) } };
      }
      if (procedure === "ingestion.items") {
        return {
          result: {
            data: { items: [], nextCursor: null, itemCount: 0, unreadCount: 0 },
          },
        };
      }
      if (procedure === "preferences.completeOnboarding") {
        completedAt = completedAt ?? "2026-09-06T00:00:00.000Z";
        return {
          result: {
            data: {
              layout: "standard",
              refreshInterval: 1800,
              timezone: "UTC",
              revision: 0,
              onboardingCompletedAt: completedAt,
              categories: [],
            },
          },
        };
      }
      if (procedure === "ingestion.subscribe") {
        return {
          result: {
            data: {
              status: "added",
              feedId: "feed-direct",
              title: "Direct Feed",
              description: null,
              canonicalUrl: "https://example.com/feed.xml",
              siteUrl: null,
              iconUrl: "https://example.com/favicon.ico",
            },
          },
        };
      }
      if (procedure === "onboarding.addFeeds") {
        const input = body[String(index)] ?? { entries: [] };
        return {
          result: {
            data: {
              outcomes: input.entries.map(
                (entry: { feedUrl: string }, position: number) =>
                  options.failEverything || position === 1
                    ? {
                        feedUrl: entry.feedUrl,
                        status: "failed",
                        code: "not_found",
                        message: "The feed URL could not be found.",
                      }
                    : {
                        feedUrl: entry.feedUrl,
                        status: "added",
                        title: entry.feedUrl,
                        feedId: `feed-${position}`,
                      },
              ),
            },
          },
        };
      }
      return { result: { data: null } };
    });

    // Holding the response open keeps the adding step on screen long enough to
    // assert what it replaced.
    if (options.holdAdd && procedures.includes("onboarding.addFeeds")) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(responses),
    });
  });
}

test.describe("onboarding", () => {
  test("sends a reader with no feeds from the dashboard to welcome", async ({
    page,
  }) => {
    await mockOnboarding(page);
    await page.goto("/dashboard");

    await expect(page).toHaveURL(/\/welcome$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Welcome to Feedline" }),
    ).toBeVisible();
  });

  test("leaves a reader who already has feeds on the dashboard", async ({
    page,
  }) => {
    // This is the converted guest: their subscriptions migrate with them, so
    // they are never interrupted by onboarding.
    await mockOnboarding(page, { feedCount: 19 });
    await page.goto("/dashboard");

    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("does not ask again once onboarding was skipped", async ({ page }) => {
    await mockOnboarding(page, {
      onboardingCompletedAt: "2026-09-06T00:00:00.000Z",
    });
    await page.goto("/dashboard");

    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("offers the curated packs with nothing selected", async ({ page }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    const packs = page.getByRole("region", {
      name: /Frontend|Design|Backend & DevOps|General Tech|AI & ML/,
    });
    await expect(packs).toHaveCount(5);

    // Nothing is chosen for the reader; onboarding suggests, it does not decide.
    await expect(
      page.getByRole("button", { name: "Add 0 feeds" }),
    ).toBeDisabled();
    await expect(page.getByText("Nothing selected yet.")).toBeVisible();
  });

  test("takes a whole pack and lets a single site be dropped", async ({
    page,
  }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    await page
      .getByRole("checkbox", { name: "Add the Frontend feeds" })
      .click();
    await expect(
      page.getByRole("button", { name: "Add 6 feeds" }),
    ).toBeEnabled();

    await page.getByText("Choose sites in Frontend").click();
    await page.getByRole("checkbox", { name: "Add CSS-Tricks" }).click();

    await expect(
      page.getByRole("button", { name: "Add 5 feeds" }),
    ).toBeEnabled();
  });

  test("previews the sites in a pack before anything is added", async ({
    page,
  }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    const frontend = page.getByRole("region", { name: "Frontend" });
    await expect(frontend.getByText(/CSS-Tricks/).first()).toBeVisible();

    await frontend.getByText("Choose sites in Frontend").click();
    await expect(
      frontend.getByRole("checkbox", { name: "Add Smashing Magazine" }),
    ).toBeVisible();
  });

  test("reports what was added and what failed", async ({ page }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    await page.getByRole("checkbox", { name: "Add the AI & ML feeds" }).click();
    await page.getByRole("button", { name: "Add 2 feeds" }).click();

    await expect(
      page.getByRole("heading", { name: "Your reading line is ready" }),
    ).toBeVisible();
    await expect(
      page.getByText(/1 added, 0 already in your feeds/),
    ).toBeVisible();
    await expect(
      page.getByText("The feed URL could not be found.").first(),
    ).toBeVisible();
  });

  test("says so plainly when every feed failed", async ({ page }) => {
    await mockOnboarding(page, { failEverything: true });
    await page.goto("/welcome");

    await page.getByRole("checkbox", { name: "Add the AI & ML feeds" }).click();
    await page.getByRole("button", { name: "Add 2 feeds" }).click();

    await expect(
      page.getByRole("heading", { name: "Nothing was added" }),
    ).toBeVisible();
  });

  test("replaces the picker while adding so it cannot be started twice", async ({
    page,
  }) => {
    await mockOnboarding(page, { holdAdd: true });
    await page.goto("/welcome");

    await page.getByRole("checkbox", { name: "Add the AI & ML feeds" }).click();
    await page.getByRole("button", { name: "Add 2 feeds" }).click();

    await expect(
      page.getByRole("heading", { name: "Setting up your feeds" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Add \d+ feeds?$/ }),
    ).toHaveCount(0);
  });

  test("moves focus to each new step for a screen reader", async ({ page }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    await page.getByRole("checkbox", { name: "Add the AI & ML feeds" }).click();
    await page.getByRole("button", { name: "Add 2 feeds" }).click();

    await expect(
      page.getByRole("heading", { name: "Your reading line is ready" }),
    ).toBeFocused();
  });

  test("adds a feed by address for a reader who already follows sites", async ({
    page,
  }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    await page
      .getByLabel("Feed or site address")
      .fill("https://example.com/feed.xml");
    await page.getByRole("button", { name: "Add feed" }).click();

    await expect(
      page.getByText("Direct Feed was added to your feeds."),
    ).toBeVisible();
  });

  test("offers the OPML path as a peer of the starter packs", async ({
    page,
  }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    await page.getByRole("link", { name: "Import an OPML file" }).click();
    await expect(page).toHaveURL(/\/feeds\/import$/);
  });

  test("skips to the dashboard and does not come back", async ({ page }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // Navigating away is not proof the skip was recorded: finish() deliberately
    // leaves rather than trapping the reader, even when the mutation fails. Drop
    // the session-only guard and reload, so the only thing that can keep the
    // dashboard on screen is the completion the server now reports.
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole("heading", { name: "All Items" }),
    ).toBeVisible();
  });

  test("keeps back and forward working across the flow", async ({ page }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    await page.getByRole("link", { name: "Import an OPML file" }).click();
    await expect(page).toHaveURL(/\/feeds\/import$/);

    await page.goBack();
    await expect(page).toHaveURL(/\/welcome$/);
    await expect(
      page.getByRole("heading", { name: "What do you want to read about?" }),
    ).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(/\/feeds\/import$/);
  });

  test("completes a whole pack using the keyboard alone", async ({ page }) => {
    await mockOnboarding(page);
    await page.goto("/welcome");

    const packCheckbox = page.getByRole("checkbox", {
      name: "Add the Frontend feeds",
    });
    await packCheckbox.focus();
    await expect(packCheckbox).toBeFocused();
    await page.keyboard.press("Space");
    await expect(packCheckbox).toBeChecked();

    const addButton = page.getByRole("button", { name: "Add 6 feeds" });
    await addButton.focus();
    await page.keyboard.press("Enter");

    await expect(
      page.getByRole("heading", {
        name: /reading line is ready|Nothing was added/,
      }),
    ).toBeVisible();
  });

  test("does not tell a reader they follow nothing when it cannot tell", async ({
    page,
  }) => {
    await mockOnboarding(page, {
      feedCount: 19,
      onboardingCompletedAt: "2026-09-06T00:00:00.000Z",
      failNavigation: true,
    });

    // The guard has already offered onboarding this session, so it returns
    // before reading anything and the dashboard renders on whatever the shell
    // managed to load. Navigation failed; the reader's subscriptions did not.
    await page.addInitScript(() => {
      sessionStorage.setItem(
        "feedline:onboarding-offered:v1:user-onboarding",
        "1",
      );
    });
    await page.goto("/dashboard");

    await expect(page).toHaveURL(/\/dashboard$/);
    // Positively: the reader is told their feeds have not arrived, which is
    // true either way, rather than that they follow nothing, which may not be.
    await expect(
      page.getByRole("heading", { name: "Nothing has arrived yet" }),
    ).toBeVisible();
    await expect(page.getByText("Your reading desk is quiet")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Choose starter feeds" }),
    ).toHaveCount(0);
  });

  test("tells a guest there is nothing to set up", async ({ page }) => {
    await mockOnboarding(page, { isGuest: true });
    await page.goto("/welcome");

    await expect(
      page.getByText(/reading the curated collection as a guest/),
    ).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
  });
});
