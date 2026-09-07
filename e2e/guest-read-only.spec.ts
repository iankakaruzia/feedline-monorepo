import { expect, test } from "@playwright/test";

process.env.DATABASE_URL ??=
  "postgresql://postgres:password@127.0.0.1:5432/feedline-monorepo";
process.env.BETTER_AUTH_SECRET ??= "test-secret-with-at-least-32-characters!!";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.CORS_ORIGIN ??= "http://localhost:3001";
process.env.RESEND_API_KEY ??= "re_test_key";
process.env.RESEND_FROM_EMAIL ??= "Feedline <auth@ikro.app>";

const someId = "00000000-0000-4000-8000-0000000000aa";

// Refreshing is deliberately absent: a guest owns the curated subscriptions and
// may refresh them, which apps/server/src/app.integration.test.ts covers. Only
// feed *management* and the durable preferences stay behind an account.
const forbiddenMutations = [
  ["ingestion.subscribe", { url: "https://example.com/feed.xml" }],
  ["ingestion.assignCategory", { subscriptionId: someId, categoryId: null }],
  [
    "ingestion.updateSubscription",
    { subscriptionId: someId, customTitle: "Mine" },
  ],
  ["ingestion.removeSubscription", { subscriptionId: someId }],
  ["preferences.createCategory", { revision: 0, name: "Guest category" }],
  [
    "preferences.renameCategory",
    { revision: 0, categoryId: someId, name: "Guest category" },
  ],
  ["preferences.reorderCategories", { revision: 0, orderedCategoryIds: [] }],
  ["preferences.requestDeleteCategory", { revision: 0, categoryId: someId }],
  ["preferences.undoDeleteCategory", { revision: 0, categoryId: someId }],
  ["preferences.update", { revision: 0, refreshInterval: 900 }],
  ["preferences.update", { revision: 0, timezone: "Europe/Lisbon" }],
] as const;

test("guest feed management is refused by the server and the prompt stays accessible", async ({
  browser,
}) => {
  test.slow();
  const { db } = await import("../packages/db/src/index");
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  let guestOwnerId: string | undefined;

  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Try as Guest" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    guestOwnerId = await page.evaluate(async () => {
      const response = await fetch("http://localhost:3000/trpc/privateData", {
        credentials: "include",
      });
      const body = (await response.json()) as {
        result: { data: { ownerId: string; isGuest: boolean } };
      };
      return body.result.data.isGuest ? body.result.data.ownerId : undefined;
    });
    expect(guestOwnerId).toBeTruthy();

    const refusals = await page.evaluate(
      async (mutations) => {
        const results: Array<{ procedure: string; status: number }> = [];
        for (const [procedure, input] of mutations) {
          const response = await fetch(
            `http://localhost:3000/trpc/${procedure}`,
            {
              body: JSON.stringify(input),
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              method: "POST",
            },
          );
          results.push({ procedure, status: response.status });
        }
        return results;
      },
      forbiddenMutations as unknown as Array<[string, unknown]>,
    );
    expect(refusals.filter(({ status }) => status !== 403)).toEqual([]);

    const allowed = await page.evaluate(async () => {
      const response = await fetch(
        "http://localhost:3000/trpc/ingestion.markAllAsRead",
        {
          body: "{}",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          method: "POST",
        },
      );
      return response.status;
    });
    expect(allowed).toBe(200);

    const prompt = page.getByRole("complementary", {
      name: "Keep Your Reading Line",
    });
    await expect(prompt).toHaveCount(0);

    const compactLayout = page.getByRole("radio", { name: "Compact" });
    const preferenceUpdate = page.waitForResponse(
      (response) =>
        response.url().includes("/trpc/preferences.update") &&
        response.request().method() === "POST" &&
        response.ok(),
    );
    await compactLayout.click();
    await preferenceUpdate;
    await expect(compactLayout).toBeChecked();

    await expect(prompt).toBeVisible();
    // The prompt renders above the page title, so it must not add a heading.
    await expect(prompt.getByRole("heading")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 1, name: "All Items" }),
    ).toBeVisible();
    await expect(compactLayout).toBeFocused();

    await page.getByRole("button", { name: "Dismiss account prompt" }).click();
    await expect(prompt).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.activeElement?.hasAttribute("data-app-shell-heading"),
        ),
      )
      .toBe(true);

    await page.route(
      (url) => url.pathname.includes("ingestion.health"),
      (route) =>
        route.fulfill({
          body: "{}",
          contentType: "application/json",
          status: 500,
        }),
    );
    await page
      .getByRole("navigation", { name: "Application" })
      .getByRole("link", { name: "Feeds", exact: true })
      .click();

    // The query client retries with backoff before it surfaces the failure.
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Unable to load feed health." }),
    ).toBeVisible({ timeout: 30_000 });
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
  } finally {
    await context.close();
    await db.$client.query("DELETE FROM \"user\" WHERE id = COALESCE($1, '')", [
      guestOwnerId ?? null,
    ]);
  }
});
