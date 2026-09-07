import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const opml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>Export</title></head>
  <body>
    <outline text="Frontend">
      <outline type="rss" text="CSS-Tricks" xmlUrl="https://css-tricks.com/feed/" />
      <outline text="Smashing (no type)" xmlUrl="https://smashingmagazine.com/feed/" />
    </outline>
    <outline text="Nested">
      <outline text="Subcategory">
        <outline type="rss" text="Deeply nested" xmlUrl="https://nested.example/feed.xml" />
      </outline>
    </outline>
    <outline type="rss" text="Repeat of CSS-Tricks" xmlurl="https://css-tricks.com/feed/" />
    <outline xmlUrl="https://bare.example/feed.xml" />
  </body>
</opml>`;

/**
 * Mirrors the real preview response for the file above: entry order and
 * statuses come from the server, so the spec drives the UI, not the parser.
 */
const preview = {
  groups: [
    {
      categoryName: "Frontend",
      entries: [
        {
          title: "CSS-Tricks",
          feedUrl: "https://css-tricks.com/feed/",
          canonicalUrl: "https://css-tricks.com/feed/",
          siteUrl: null,
          categoryName: "Frontend",
          status: "new",
        },
        {
          title: "Smashing (no type)",
          feedUrl: "https://smashingmagazine.com/feed/",
          canonicalUrl: "https://smashingmagazine.com/feed/",
          siteUrl: null,
          categoryName: "Frontend",
          status: "already-subscribed",
        },
      ],
    },
    {
      categoryName: "Subcategory",
      entries: [
        {
          title: "Deeply nested",
          feedUrl: "https://nested.example/feed.xml",
          canonicalUrl: "https://nested.example/feed.xml",
          siteUrl: null,
          categoryName: "Subcategory",
          status: "new",
        },
      ],
    },
    {
      categoryName: null,
      entries: [
        {
          title: "Repeat of CSS-Tricks",
          feedUrl: "https://css-tricks.com/feed/",
          canonicalUrl: "https://css-tricks.com/feed/",
          siteUrl: null,
          categoryName: null,
          status: "duplicate-in-file",
        },
        {
          title: null,
          feedUrl: "https://bare.example/feed.xml",
          canonicalUrl: "https://bare.example/feed.xml",
          siteUrl: null,
          categoryName: null,
          status: "new",
        },
      ],
    },
  ],
  summary: {
    totalEntries: 5,
    uniqueEntries: 4,
    alreadySubscribed: 1,
    duplicatesInFile: 1,
    invalidUrlCount: 0,
  },
};

async function mockImportRoute(
  page: Page,
  options: { isGuest?: boolean; holdImport?: boolean } = {},
) {
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-opml",
          userId: "user-opml",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-opml",
          name: "Import User",
          email: "opml@example.com",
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
      if (procedure === "opml.preview") {
        return { result: { data: preview } };
      }
      if (procedure === "opml.importChunk") {
        const input = body[String(index)] ?? { entries: [] };
        return {
          result: {
            data: {
              outcomes: input.entries.map(
                (entry: { feedUrl: string }, position: number) =>
                  position === 0
                    ? {
                        feedUrl: entry.feedUrl,
                        status: "added",
                        title: entry.feedUrl,
                        feedId: `feed-${position}`,
                      }
                    : {
                        feedUrl: entry.feedUrl,
                        status: "failed",
                        code: "not_found",
                        message: "The feed URL could not be found.",
                      },
              ),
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
            },
          },
        };
      }
      return { result: { data: null } };
    });

    // Holding the import response open keeps the importing step on screen
    // long enough to assert what it replaced.
    if (options.holdImport && procedures.includes("opml.importChunk")) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(responses),
    });
  });
}

async function chooseFile(page: Page) {
  await page.locator('input[type="file"]').setInputFiles({
    name: "subscriptions.opml",
    mimeType: "text/x-opml",
    buffer: Buffer.from(opml, "utf8"),
  });
}

test.describe("OPML import", () => {
  test("previews a file grouped by category with duplicates unchecked", async ({
    page,
  }) => {
    await mockImportRoute(page);
    await page.goto("/feeds/import");

    await expect(
      page.getByRole("heading", { level: 1, name: "Import subscriptions" }),
    ).toBeVisible();

    await chooseFile(page);

    await expect(
      page.getByRole("heading", { name: "Review subscriptions.opml" }),
    ).toBeVisible();

    // Categories appear in file order, with Uncategorized last.
    const groups = page.getByRole("region", {
      name: /Frontend|Subcategory|Uncategorized/,
    });
    await expect(groups).toHaveCount(3);

    // A feed already subscribed and a feed repeated in the file start off.
    await expect(
      page.getByRole("checkbox", { name: "Import Smashing (no type)" }),
    ).not.toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: "Import Repeat of CSS-Tricks" }),
    ).not.toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: "Import CSS-Tricks" }),
    ).toBeChecked();

    // Three of the five entries are new, so that is what the button offers.
    await expect(
      page.getByRole("button", { name: "Import 3 feeds" }),
    ).toBeEnabled();
  });

  test("selects a whole category and reflects the new count", async ({
    page,
  }) => {
    await mockImportRoute(page);
    await page.goto("/feeds/import");
    await chooseFile(page);

    await page
      .getByRole("checkbox", { name: "Select every feed in Frontend" })
      .click();

    await expect(
      page.getByRole("checkbox", { name: "Import Smashing (no type)" }),
    ).toBeChecked();
    await expect(
      page.getByRole("button", { name: "Import 4 feeds" }),
    ).toBeVisible();
  });

  test("disables the import button when nothing is selected", async ({
    page,
  }) => {
    await mockImportRoute(page);
    await page.goto("/feeds/import");
    await chooseFile(page);

    for (const name of [
      "Select every feed in Frontend",
      "Select every feed in Subcategory",
      "Select every feed in Uncategorized",
    ]) {
      const checkbox = page.getByRole("checkbox", { name });
      // Click twice where a category is partly selected: on, then off.
      await checkbox.click();
      if (await checkbox.isChecked()) await checkbox.click();
    }

    await expect(
      page.getByRole("button", { name: "Import 0 feeds" }),
    ).toBeDisabled();
  });

  test("reaches the file picker and the preview by keyboard alone", async ({
    page,
  }) => {
    await mockImportRoute(page);
    await page.goto("/feeds/import");

    const fileInput = page.locator('input[type="file"]');
    await fileInput.focus();
    await expect(fileInput).toBeFocused();

    await chooseFile(page);

    // Focus moves to the new step's heading so a screen reader lands there.
    await expect(
      page.getByRole("heading", { name: "Review subscriptions.opml" }),
    ).toBeFocused();
  });

  test("reports what was added and what failed", async ({ page }) => {
    await mockImportRoute(page);
    await page.goto("/feeds/import");
    await chooseFile(page);

    await page.getByRole("button", { name: "Import 3 feeds" }).click();

    await expect(
      page.getByRole("heading", { name: "Import finished" }),
    ).toBeVisible();
    await expect(
      page.getByText(/1 added, 0 skipped as duplicates/),
    ).toBeVisible();
    await expect(
      page.getByText("The feed URL could not be found.").first(),
    ).toBeVisible();
  });

  test("replaces the preview while importing so it cannot be started twice", async ({
    page,
  }) => {
    await mockImportRoute(page, { holdImport: true });
    await page.goto("/feeds/import");
    await chooseFile(page);

    await page.getByRole("button", { name: "Import 3 feeds" }).click();

    await expect(
      page.getByRole("heading", { name: "Importing feeds" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Import \d+ feeds?$/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("checkbox", { name: "Import CSS-Tricks" }),
    ).toHaveCount(0);
  });

  test("sends a guest back to feeds instead of the importer", async ({
    page,
  }) => {
    await mockImportRoute(page, { isGuest: true });
    await page.goto("/feeds/import");

    await expect(
      page.getByText(/Importing feeds needs an account/),
    ).toBeVisible();
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
  });
});
