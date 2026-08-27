import { expect, test } from "@playwright/test";

const itemId = "00000000-0000-4000-8000-000000000001";

async function signUp(page: Parameters<typeof test>[1]["page"], name: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill(name);
  await page
    .getByLabel("Email")
    .fill(
      `${name.toLowerCase().replaceAll(" ", "-")}-${Date.now()}@example.com`,
    );
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function mockItem(
  page: Parameters<typeof test>[1]["page"],
  item: object,
) {
  await page.route("**/trpc/ingestion.item*", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([{ result: { data: { json: item } } }]),
    });
  });
}

test("renders a full article safely with metadata, media, code, and source link", async ({
  page,
}) => {
  await signUp(page, "Article Reader Full");
  await mockItem(page, {
    id: itemId,
    title: "A useful article",
    contentHtml:
      '<h2>Context</h2><p>Read the <a href="https://example.com">source</a>.</p><img src="https://example.com/hero.jpg" width="640" height="360" alt="A landscape"><pre><code>const answer = 42;</code></pre>',
    author: "Ada Lovelace",
    itemUrl: "https://example.com/article",
    publishedAt: "2026-08-20T12:00:00.000Z",
    receivedAt: "2026-08-21T12:00:00.000Z",
    sourceTitle: "Example Journal",
    sourceUrl: "https://example.com/feed.xml",
    iconUrl: null,
  });

  await page.goto(`/dashboard/articles/${itemId}`);

  await expect(
    page.getByRole("heading", { level: 1, name: "A useful article" }),
  ).toBeVisible();
  await expect(page.getByText("Ada Lovelace")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Context" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "source" })).toHaveAttribute(
    "href",
    "https://example.com/",
  );
  await expect(page.locator("article img")).toHaveAttribute("loading", "lazy");
  await expect(page.locator("pre code")).toContainText("const answer = 42;");
  await expect(
    page.getByRole("link", { name: "Read original article" }),
  ).toHaveAttribute("rel", "noopener noreferrer");
});

test("uses explicit fallbacks for excerpt-only articles and missing metadata", async ({
  page,
}) => {
  await signUp(page, "Article Reader Fallback");
  await mockItem(page, {
    id: itemId,
    title: "",
    contentHtml: null,
    author: null,
    itemUrl: "https://example.com/article",
    publishedAt: null,
    receivedAt: "2026-08-21T12:00:00.000Z",
    sourceTitle: "",
    sourceUrl: "https://example.com/feed.xml",
    iconUrl: null,
  });

  await page.goto(`/dashboard/articles/${itemId}`);

  await expect(
    page.getByRole("heading", { level: 1, name: "Untitled article" }),
  ).toBeVisible();
  await expect(page.getByText("Untitled feed")).toBeVisible();
  await expect(
    page.getByText("This feed supplied an excerpt only."),
  ).toBeVisible();
  await expect(page.getByText("Author not available")).toBeVisible();
  await expect(page.getByText("Publication date not available")).toBeVisible();
});

test("keeps unsafe and unsupported article markup out of the document", async ({
  page,
}) => {
  await signUp(page, "Article Reader Safety");
  await mockItem(page, {
    id: itemId,
    title: "Sanitized article",
    contentHtml: "<p>Safe text</p><table><tr><td>Data</td></tr></table>",
    author: null,
    itemUrl: "https://example.com/article",
    publishedAt: "2026-08-20T12:00:00.000Z",
    receivedAt: "2026-08-21T12:00:00.000Z",
    sourceTitle: "Example Journal",
    sourceUrl: "https://example.com/feed.xml",
    iconUrl: null,
  });

  await page.goto(`/dashboard/articles/${itemId}`);

  await expect(page.getByText("Safe text")).toBeVisible();
  await expect(page.locator("script")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.getByText("Data")).toBeVisible();
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 1280);
});

test("orders keyboard focus from back to source and article links", async ({
  page,
}) => {
  await signUp(page, "Article Reader Keyboard");
  await mockItem(page, {
    id: itemId,
    title: "Keyboard article",
    contentHtml: '<p><a href="https://example.com/inside">Inside link</a></p>',
    author: "Author",
    itemUrl: "https://example.com/article",
    publishedAt: "2026-08-20T12:00:00.000Z",
    receivedAt: "2026-08-21T12:00:00.000Z",
    sourceTitle: "Example Journal",
    sourceUrl: "https://example.com/feed.xml",
    iconUrl: null,
  });

  await page.goto(`/dashboard/articles/${itemId}`);
  await page.getByRole("link", { name: "Back to items" }).focus();
  await expect(page).toHaveFocused("a");
  await page.keyboard.press("Tab");
  await expect(page).toHaveFocused(
    page.getByRole("link", { name: "Read original article" }),
  );
  await page.keyboard.press("Tab");
  await expect(page).toHaveFocused(
    page.getByRole("link", { name: "Inside link" }),
  );
});

test("fits narrow viewports without page-level horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signUp(page, "Article Reader Mobile");
  await mockItem(page, {
    id: itemId,
    title: "A narrow article",
    contentHtml:
      "<pre><code>an-extremely-long-unbroken-code-value-that-must-scroll-inside-its-block</code></pre>",
    author: "Author",
    itemUrl: "https://example.com/article",
    publishedAt: "2026-08-20T12:00:00.000Z",
    receivedAt: "2026-08-21T12:00:00.000Z",
    sourceTitle: "Example Journal",
    sourceUrl: "https://example.com/feed.xml",
    iconUrl: null,
  });

  await page.goto(`/dashboard/articles/${itemId}`);

  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 375);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
