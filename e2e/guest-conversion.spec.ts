import { randomUUID } from "node:crypto";
import { expect, type Locator, test } from "@playwright/test";

const password = "correct horse battery staple";

process.env.DATABASE_URL ??=
  "postgresql://postgres:password@127.0.0.1:5432/feedline-monorepo";
process.env.BETTER_AUTH_SECRET ??= "test-secret-with-at-least-32-characters!!";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.CORS_ORIGIN ??= "http://localhost:3001";
process.env.RESEND_API_KEY ??= "re_test_key";
process.env.RESEND_FROM_EMAIL ??= "Feedline <auth@ikro.app>";

async function expectVisibleFocusIndicator(locator: Locator) {
  await expect(locator).toBeFocused();
  expect(
    await locator.evaluate((element) => {
      const style = getComputedStyle(element);
      return style.outlineStyle !== "none" || style.boxShadow !== "none";
    }),
  ).toBe(true);
}

test("a guest can evaluate Feedline and keep their reading setup after sign-up", async ({
  browser,
}) => {
  test.slow();
  const { db } = await import("../packages/db/src/index");
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  const runId = randomUUID().replaceAll("-", "");
  const email = `guest-conversion-${runId}@example.com`;
  const titleTerm = `title${runId}`;
  const descriptionTerm = `description${runId}`;
  const articleTitle = `A ${titleTerm} guest journey`;
  const descriptionTitle = `A second guest journey ${runId}`;
  const itemIds = [randomUUID(), randomUUID()];
  let guestOwnerId: string | undefined;

  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Try as Guest" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("button", { name: "Guest" })).toBeVisible();
    await expect(
      page.getByRole("complementary", { name: "Keep Your Reading Line" }),
    ).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "Standard" })).toBeChecked();
    await expect(
      page.getByRole("radio", { name: "Compact" }),
    ).not.toBeChecked();
    expect(
      await page.evaluate(
        () => matchMedia("(prefers-reduced-motion: reduce)").matches,
      ),
    ).toBe(true);

    guestOwnerId = await page.evaluate(async () => {
      const response = await fetch("http://localhost:3000/trpc/privateData", {
        credentials: "include",
      });
      const body = (await response.json()) as {
        result: { data: { ownerId: string } };
      };
      return body.result.data.ownerId;
    });

    const seededFeed = await db.$client.query<{
      category_id: string;
      feed_id: string;
    }>(
      `SELECT s.category_id, s.feed_id
       FROM subscription s
       INNER JOIN feed f ON f.id = s.feed_id
       WHERE s.owner_id = $1 AND f.title = 'CSS-Tricks'`,
      [guestOwnerId],
    );
    const fixtureFeed = seededFeed.rows[0];
    if (!fixtureFeed?.category_id) {
      throw new Error("Expected the curated CSS-Tricks guest subscription");
    }

    await db.$client.query(
      `INSERT INTO feed_item (
         id, feed_id, identity_kind, identity_value, title, summary,
         content_html, author, item_url, published_at, received_at
       )
       VALUES
         ($1, $3, 'guid', $4, $5, $6, $7, $8, $9, $10, $10),
         ($2, $3, 'guid', $11, $12, $13, $14, $8, $15, $10, $10)`,
      [
        itemIds[0],
        itemIds[1],
        fixtureFeed.feed_id,
        `guest-conversion-title-${runId}`,
        articleTitle,
        "A deterministic excerpt for the complete conversion journey.",
        "<p>The deterministic guest article body.</p>",
        "Feedline E2E",
        `https://example.com/guest-conversion/${runId}/title`,
        "2099-01-01T12:00:00.000Z",
        `guest-conversion-description-${runId}`,
        descriptionTitle,
        `A summary containing ${descriptionTerm} for search coverage.`,
        "<p>The second deterministic guest article body.</p>",
        `https://example.com/guest-conversion/${runId}/description`,
      ],
    );

    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: "All Items" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: articleTitle })).toBeVisible();

    const navigation = page.getByRole("navigation", { name: "Application" });
    await navigation.getByRole("link").filter({ hasText: "Frontend" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Frontend" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: articleTitle })).toBeVisible();

    await navigation
      .getByRole("link")
      .filter({ hasText: "CSS-Tricks" })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "CSS-Tricks" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: articleTitle })).toBeVisible();

    await navigation.getByRole("link", { name: "Search", exact: true }).click();
    const searchInput = page.getByRole("searchbox", {
      name: "Search your feeds",
    });
    await searchInput.fill(titleTerm);
    await expect(
      page.getByRole("link", { name: new RegExp(titleTerm) }),
    ).toBeVisible();
    await searchInput.fill(descriptionTerm);
    await expect(
      page.getByRole("link", { name: descriptionTitle }),
    ).toBeVisible();

    await navigation
      .getByRole("link", { name: "All Items", exact: true })
      .click();
    const standardLayout = page.getByRole("radio", { name: "Standard" });
    const compactLayout = page.getByRole("radio", { name: "Compact" });
    await expect(standardLayout).toBeChecked();
    const preferenceUpdate = page.waitForResponse(
      (response) =>
        response.url().includes("/trpc/preferences.update") &&
        response.request().method() === "POST" &&
        response.ok(),
    );
    await compactLayout.click();
    await preferenceUpdate;
    await expect(compactLayout).toBeChecked();
    await expect(standardLayout).not.toBeChecked();
    await expect(
      page.getByRole("complementary", { name: "Keep Your Reading Line" }),
    ).toBeVisible();
    const promptCta = page.getByRole("link", { name: "Create Account" });
    const promptDismiss = page.getByRole("button", {
      name: "Dismiss account prompt",
    });
    await expect(promptCta).toHaveAttribute("href", /returnTo=%2Fdashboard/);
    await expect(promptDismiss).toHaveAttribute(
      "aria-label",
      "Dismiss account prompt",
    );
    await expect(promptDismiss).toHaveAttribute("type", "button");
    await expect(promptDismiss.locator("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    await promptCta.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expectVisibleFocusIndicator(promptCta);
    await page.keyboard.press("Tab");
    await expectVisibleFocusIndicator(promptDismiss);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        )
        .toBe(true);
      await expect(promptDismiss).toBeVisible();
    }

    await promptDismiss.click();
    await expect(
      page.getByRole("complementary", { name: "Keep Your Reading Line" }),
    ).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("radio", { name: "Compact" })).toBeChecked({
      timeout: 15_000,
    });
    await expect(
      page.getByRole("complementary", { name: "Keep Your Reading Line" }),
    ).toHaveCount(0);

    await page.getByRole("link", { name: articleTitle }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: articleTitle }),
    ).toBeVisible();
    await expect(
      page.getByText("The deterministic guest article body."),
    ).toBeVisible();
    await page.getByRole("link", { name: "Back to items" }).click();
    await expect(
      page.getByRole("button", { name: `Mark ${articleTitle} as unread` }),
    ).toBeVisible();
    await expect(
      page.getByRole("complementary", { name: "Keep Your Reading Line" }),
    ).toHaveCount(0);

    await navigation.getByRole("link", { name: "Feeds", exact: true }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: "Curated feeds" }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Curated guest feeds" }),
    ).toHaveCount(1);
    await expect(
      page
        .getByRole("list", { name: "Curated guest feeds" })
        .getByRole("listitem"),
    ).toHaveCount(19);
    await expect(page.getByLabel("Feed URL")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add feed" })).toHaveCount(0);
    await expect(page.getByLabel(/^Category for /)).toHaveCount(0);
    await expect(page.getByLabel(/^Custom title for /)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save feed" })).toHaveCount(
      0,
    );
    await expect(page.getByLabel("New category name")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Create category" }),
    ).toHaveCount(0);
    await expect(page.getByLabel(/^Rename /)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Move (up|down) / }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Delete / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Retry / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
    await expect(page.getByLabel("Layout")).toHaveCount(0);
    await expect(page.getByLabel("Refresh interval")).toHaveCount(0);
    await expect(page.getByLabel("Timezone")).toHaveCount(0);

    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        )
        .toBe(true);
    }

    await page.getByRole("link", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/\/login\?returnTo=%2Ffeeds$/);
    await page
      .getByRole("button", { name: "Need an account? Sign Up" })
      .click();
    await page.getByLabel("Name").fill("Converted Guest");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign Up" }).click();

    await expect(page).toHaveURL(/\/feeds$/);
    await page.reload();
    await expect(
      page.getByRole("heading", { level: 2, name: "Your feeds" }),
    ).toBeVisible();
    await expect(page.getByLabel("Layout")).toHaveValue("compact");
    await expect(
      page.getByRole("list", { name: "Subscribed feeds" }),
    ).toHaveCount(1);
    await expect(
      page
        .getByRole("list", { name: "Subscribed feeds" })
        .getByRole("listitem"),
    ).toHaveCount(19);

    await navigation
      .getByRole("link", { name: "All Items", exact: true })
      .click();
    await page.reload();
    await expect(page.getByRole("radio", { name: "Compact" })).toBeChecked();
    await expect(
      page.getByRole("button", { name: `Mark ${articleTitle} as unread` }),
    ).toBeVisible();
    await expect(
      navigation.getByRole("link").filter({ hasText: "Frontend" }),
    ).toBeVisible();
    await expect(
      navigation.getByRole("link").filter({ hasText: "CSS-Tricks" }),
    ).toBeVisible();
  } finally {
    await context.close();
    await db.$client.query(
      `DELETE FROM "user"
       WHERE email = $1 OR id = COALESCE($2, '')`,
      [email, guestOwnerId],
    );
    await db.$client.query("DELETE FROM feed_item WHERE id = ANY($1::uuid[])", [
      itemIds,
    ]);
  }
});
