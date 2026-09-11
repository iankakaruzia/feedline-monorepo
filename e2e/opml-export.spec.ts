import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { signUpAndSkipOnboarding } from "./support/accounts";

const exportedFile = {
  filename: "feedline-subscriptions-2026-09-07.opml",
  feedCount: 2,
  categoryCount: 1,
  content: `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>Feedline Subscriptions</title>
  </head>
  <body>
    <outline text="Frontend" title="Frontend">
      <outline type="rss" text="CSS-Tricks" title="CSS-Tricks" xmlUrl="https://css-tricks.com/feed/" />
    </outline>
    <outline type="rss" text="Loose" title="Loose" xmlUrl="https://loose.example/feed.xml" />
  </body>
</opml>
`,
};

const subscription = {
  id: "subscription-1",
  feedId: "feed-1",
  title: "CSS-Tricks",
  description: null,
  canonicalUrl: "https://css-tricks.com/feed/",
  siteUrl: null,
  iconUrl: null,
  categoryId: null,
  customTitle: null,
  health: "active",
  lastSuccessfulFetchAt: "2026-09-07T00:00:00.000Z",
  likelyPermanentFailureAt: null,
  failureCount: 0,
  errorCategory: null,
};

/**
 * Stubs only what /feeds reads, so the spec exercises the export control
 * rather than the rest of the page.
 */
async function mockFeedsRoute(page: Page, subscriptions: unknown[]) {
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-export",
          userId: "user-export",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-export",
          name: "Export User",
          email: "export@example.com",
          emailVerified: true,
          isAnonymous: false,
        },
      }),
    });
  });

  await page.route("**/trpc/**", async (route) => {
    const procedures =
      new URL(route.request().url()).pathname.split("/trpc/")[1]?.split(",") ??
      [];

    const responses = procedures.map((procedure) => {
      if (procedure === "ingestion.subscriptions") {
        return { result: { data: subscriptions } };
      }
      if (procedure === "opml.export") {
        return { result: { data: exportedFile } };
      }
      if (procedure === "ingestion.health") {
        return {
          result: {
            data: {
              counts: { active: 0, stale: 0, error: 0 },
              failing: { temporary: 0, permanent: 0 },
              feeds: [],
            },
          },
        };
      }
      if (procedure === "ingestion.navigation") {
        return {
          result: {
            data: {
              categories: [],
              uncategorized: {
                itemCount: 0,
                unreadCount: 0,
                feeds: [],
              },
              total: { itemCount: 0, unreadCount: 0 },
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
              refreshInterval: 1800,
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

test.describe("OPML export", () => {
  test("downloads the file the server named and says what was in it", async ({
    page,
  }) => {
    await mockFeedsRoute(page, [subscription]);
    await page.goto("/feeds");

    const control = page.getByRole("button", { name: "Export OPML" });
    await expect(control).toBeVisible();

    const download = await Promise.all([
      page.waitForEvent("download"),
      control.click(),
    ]).then(([event]) => event);

    expect(download.suggestedFilename()).toBe(exportedFile.filename);
    await expect(
      page.getByRole("status").filter({
        hasText: `Download started for ${exportedFile.filename} with 2 feeds across 1 category.`,
      }),
    ).toBeVisible();
  });

  test("is absent for an account that follows nothing", async ({ page }) => {
    await mockFeedsRoute(page, []);
    await page.goto("/feeds");

    await expect(
      page.getByRole("heading", { level: 1, name: "Feeds", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Export OPML" })).toHaveCount(
      0,
    );
    // The empty state is the answer instead: an empty file would tell the
    // reader nothing they did not already know.
    await expect(
      page.getByRole("link", { name: "Choose starter feeds" }),
    ).toBeVisible();
  });

  test("a new account is offered import rather than an empty export", async ({
    page,
  }) => {
    await page.goto("/login");
    await signUpAndSkipOnboarding(page, {
      name: "Export Empty User",
      email: `opml-export-${Date.now()}@example.com`,
    });
    await page.goto("/feeds");

    await expect(
      page.getByRole("heading", { level: 1, name: "Feeds", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Export OPML" })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("link", { name: "Import an OPML file" }).first(),
    ).toBeVisible();
  });

  test("a guest can take the curated collection with them", async ({
    page,
  }) => {
    test.slow();

    await page.goto("/");
    await page.getByRole("button", { name: "Try as Guest" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/feeds");

    const control = page.getByRole("button", { name: "Export OPML" });
    await expect(control).toBeVisible();

    const download = await Promise.all([
      page.waitForEvent("download"),
      control.click(),
    ]).then(([event]) => event);

    expect(download.suggestedFilename()).toMatch(
      /^feedline-subscriptions-\d{4}-\d{2}-\d{2}\.opml$/,
    );

    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    const content = Buffer.concat(chunks).toString("utf8");

    expect(content).toContain('<opml version="2.0">');
    expect(content).toContain('<outline text="Frontend" title="Frontend">');
    expect(content).toContain('xmlUrl="https://css-tricks.com/feed/"');
    // The curated collection is 19 feeds across 5 categories.
    expect(content.match(/xmlUrl=/g)).toHaveLength(19);
    // Nothing about how a feed is doing, or what has been read, belongs in a
    // file handed to another product.
    expect(content).not.toContain("health");
    expect(content).not.toContain("unread");
  });
});
