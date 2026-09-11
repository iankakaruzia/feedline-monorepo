import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const itemId = "00000000-0000-4000-8000-000000000001";
const delayedItem = {
  id: itemId,
  title: "Delayed article",
  contentHtml: "<p>Article body</p>",
  author: "Author",
  itemUrl: "https://example.com/article",
  publishedAt: "2026-08-20T12:00:00.000Z",
  receivedAt: "2026-08-21T12:00:00.000Z",
  sourceTitle: "Example Journal",
  sourceUrl: "https://example.com/feed.xml",
  iconUrl: null,
};

async function authenticate(page: Page) {
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-article-reader",
          userId: "user-article-reader",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-article-reader",
          name: "Article Reader User",
          email: "article-reader@example.com",
          emailVerified: true,
        },
      }),
    });
  });
  await page.route("**/trpc/ingestion.navigation*", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([
        {
          result: {
            data: {
              categories: [],
              uncategorized: { feeds: [], unreadCount: 0 },
              total: { unreadCount: 0 },
              saved: { count: 0 },
            },
          },
        },
      ]),
    });
  });
}

async function mockItem(
  page: Page,
  item: object,
  navigation: {
    previous: { id: string } | null;
    next: { id: string } | null;
  } | null = null,
  navigationError = false,
) {
  await page.route("**/trpc/*", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const procedures = pathname.split("/trpc/")[1]?.split(",") ?? [];
    if (
      !procedures.includes("ingestion.item") &&
      !procedures.includes("ingestion.itemNavigation")
    ) {
      await route.continue();
      return;
    }
    const responses = procedures.map((procedure) => {
      if (procedure === "ingestion.item") {
        // Fixtures here are about reading, not saving, so default the saved flag.
        return { result: { data: { isBookmarked: false, ...item } } };
      }
      if (procedure === "ingestion.itemNavigation") {
        return navigationError
          ? { error: { json: { message: "Navigation unavailable" } } }
          : { result: { data: navigation } };
      }
      if (procedure === "ingestion.navigation") {
        return {
          result: {
            data: {
              categories: [],
              uncategorized: { feeds: [], unreadCount: 0 },
              total: { unreadCount: 0 },
              saved: { count: 0 },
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

async function openArticle(page: Page, item: object) {
  await authenticate(page);
  await mockItem(page, item);
  await page.goto(`/dashboard/articles/${itemId}`);
}

function heldRequest() {
  let release!: () => void;
  const held = new Promise<void>((settle) => {
    release = settle;
  });
  return { held, release };
}

/**
 * Holds the article request until the test releases it, so the loading state
 * is observable. A fixed delay would be a race: the page can finish loading
 * before an assertion about "Loading article…" ever runs.
 */
async function mockDelayedItem(page: Page, hold: Promise<unknown>) {
  await page.route("**/trpc/**", async (route) => {
    const procedures =
      new URL(route.request().url()).pathname.split("/trpc/")[1]?.split(",") ??
      [];
    if (!procedures.includes("ingestion.item")) {
      await route.fallback();
      return;
    }
    await hold;
    const responses = procedures.map((procedure) => {
      if (procedure === "ingestion.item") {
        return { result: { data: delayedItem } };
      }
      if (procedure === "ingestion.itemNavigation") {
        return { result: { data: { previous: null, next: null } } };
      }
      return {
        result: {
          data: {
            categories: [],
            uncategorized: { feeds: [], unreadCount: 0 },
            total: { unreadCount: 0 },
            saved: { count: 0 },
          },
        },
      };
    });
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(responses),
    });
  });
}

test("renders a full article safely with metadata, media, code, and source link", async ({
  page,
}) => {
  await openArticle(page, {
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

test("preserves natural image ratios with partial and missing dimensions", async ({
  page,
}) => {
  await page.route("https://example.com/ratio.svg", async (route) => {
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"></svg>',
    });
  });
  await openArticle(page, {
    id: itemId,
    title: "Natural image ratios",
    contentHtml:
      '<img src="https://example.com/ratio.svg" width="400"><img src="https://example.com/ratio.svg">',
    author: null,
    itemUrl: "https://example.com/article",
    publishedAt: null,
    receivedAt: "2026-08-21T12:00:00.000Z",
    sourceTitle: "Example Journal",
    sourceUrl: "https://example.com/feed.xml",
    iconUrl: null,
  });

  const images = page.locator("article img");
  await expect(images).toHaveCount(2);
  await expect
    .poll(async () => images.nth(0).evaluate((image) => image.complete))
    .toBe(true);
  await expect
    .poll(async () =>
      images
        .nth(0)
        .evaluate(
          (image) =>
            image.getBoundingClientRect().width /
            image.getBoundingClientRect().height,
        ),
    )
    .toBeCloseTo(2, 1);
  await expect
    .poll(async () =>
      images
        .nth(1)
        .evaluate(
          (image) =>
            image.getBoundingClientRect().width /
            image.getBoundingClientRect().height,
        ),
    )
    .toBeCloseTo(2, 1);
});

test("uses explicit fallbacks for excerpt-only articles and missing metadata", async ({
  page,
}) => {
  await openArticle(page, {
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
  await openArticle(page, {
    id: itemId,
    title: "Sanitized article",
    contentHtml:
      '<p>Safe text</p><script>window.__xss = true</script><p onclick="window.__xss = true">Handler</p><iframe src="https://evil.example"></iframe><table><tr><td>Data</td></tr></table>',
    author: null,
    itemUrl: "https://example.com/article",
    publishedAt: "2026-08-20T12:00:00.000Z",
    receivedAt: "2026-08-21T12:00:00.000Z",
    sourceTitle: "Example Journal",
    sourceUrl: "https://example.com/feed.xml",
    iconUrl: null,
  });

  await expect(page.getByText("Safe text")).toBeVisible();
  await expect(page.locator(".article-content script")).toHaveCount(0);
  await expect(page.locator(".article-content iframe")).toHaveCount(0);
  await expect(page.locator(".article-content [onclick]")).toHaveCount(0);
  await expect(page.getByText("Data")).toBeVisible();
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 1280);
});

test("orders keyboard focus from back to source and article links", async ({
  page,
}) => {
  await openArticle(page, {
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

  await expect(
    page.getByRole("heading", { level: 1, name: "Keyboard article" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to items" }).focus();
  await expect(
    page.locator("a").filter({ hasText: "Back to items" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Read original article" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Save Keyboard article" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Inside link" })).toBeFocused();
});

test("fits narrow viewports without page-level horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openArticle(page, {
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

  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 375);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("announces the article loading state", async ({ page }) => {
  await authenticate(page);
  const article = heldRequest();
  await mockDelayedItem(page, article.held);

  await page.goto(`/dashboard/articles/${itemId}`);
  await expect(
    page.getByRole("status").filter({ hasText: "Loading article…" }),
  ).toBeVisible();

  article.release();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("disables loading skeleton animation when reduced motion is preferred", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await authenticate(page);
  const article = heldRequest();
  await mockDelayedItem(page, article.held);

  await page.goto(`/dashboard/articles/${itemId}`);

  await expect
    .poll(async () =>
      page
        .locator('[aria-label="Loading article"] [data-slot="skeleton"]')
        .count(),
    )
    .toBeGreaterThan(0);
  const animations = await page
    .locator('[aria-label="Loading article"] [data-slot="skeleton"]')
    .evaluateAll((skeletons) =>
      skeletons.map((skeleton) => getComputedStyle(skeleton).animationName),
    );
  expect(animations.every((animation) => animation === "none")).toBe(true);
  article.release();
});

test("shows a recoverable error state when the article cannot be loaded", async ({
  page,
}) => {
  await authenticate(page);
  await page.route("**/trpc/ingestion.item*", (route) => route.abort());

  await page.goto(`/dashboard/articles/${itemId}`);

  await expect(
    page.getByRole("heading", { name: "Article unavailable" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Return to items" }),
  ).toHaveAttribute("href", "/dashboard");
});

test("navigates within the active scope and preserves focus context", async ({
  page,
}) => {
  await authenticate(page);
  await mockItem(
    page,
    {
      id: itemId,
      title: "Scoped article",
      contentHtml: "<p>Article body</p>",
      author: "Author",
      itemUrl: "https://example.com/article",
      publishedAt: "2026-08-20T12:00:00.000Z",
      receivedAt: "2026-08-21T12:00:00.000Z",
      sourceTitle: "Example Journal",
      sourceUrl: "https://example.com/feed.xml",
      iconUrl: null,
    },
    {
      previous: { id: "00000000-0000-4000-8000-000000000002" },
      next: { id: "00000000-0000-4000-8000-000000000003" },
    },
  );
  await page.goto(
    `/dashboard/articles/${itemId}?category=00000000-0000-4000-8000-000000000004`,
  );

  await expect(
    page.getByRole("link", { name: "Newer article" }).first(),
  ).toHaveAttribute("href", /category=00000000-0000-4000-8000-000000000004/);
  await expect(
    page.getByRole("link", { name: "Older article" }).first(),
  ).toHaveAttribute("href", /category=00000000-0000-4000-8000-000000000004/);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("shows a recoverable error when article navigation cannot load", async ({
  page,
}) => {
  await authenticate(page);
  await mockItem(
    page,
    {
      id: itemId,
      title: "Navigation error article",
      contentHtml: "<p>Article body</p>",
      author: null,
      itemUrl: "https://example.com/article",
      publishedAt: "2026-08-20T12:00:00.000Z",
      receivedAt: "2026-08-21T12:00:00.000Z",
      sourceTitle: "Example Journal",
      sourceUrl: "https://example.com/feed.xml",
      iconUrl: null,
    },
    null,
    true,
  );
  await page.goto(`/dashboard/articles/${itemId}`);

  await expect(
    page.getByRole("alert", { name: "Article navigation unavailable" }),
  ).toContainText("Try again");
});
