import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const HIGHLIGHT_START = "\u0002";
const HIGHLIGHT_STOP = "\u0003";

const backendCategoryId = "00000000-0000-4000-8000-0000000000c1";
const frontendCategoryId = "00000000-0000-4000-8000-0000000000c2";
const postgresFeedId = "00000000-0000-4000-8000-0000000000f1";
const frontendFeedId = "00000000-0000-4000-8000-0000000000f2";

const mark = (text: string) => `${HIGHLIGHT_START}${text}${HIGHLIGHT_STOP}`;

type Result = {
  id: string;
  feedId: string;
  categoryId: string;
  title: string;
  titleHighlight: string;
  summaryHighlight: string;
  itemUrl: string | null;
  publishedAt: string;
  receivedAt: string;
  sourceTitle: string;
  iconUrl: null;
  hasContent: boolean;
  isRead: boolean;
};

/** Two hits for "postgres", one per category, so each filter can be told apart. */
const results: Result[] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    feedId: postgresFeedId,
    categoryId: backendCategoryId,
    title: "Tuning Postgres indexes",
    titleHighlight: `Tuning ${mark("Postgres")} indexes`,
    summaryHighlight: `A guide to ${mark("indexing")} strategies for large tables.`,
    itemUrl: "https://example.com/one",
    publishedAt: "2026-08-30T12:00:00.000Z",
    receivedAt: "2026-08-30T12:00:00.000Z",
    sourceTitle: "Planet Postgres",
    iconUrl: null,
    hasContent: true,
    isRead: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    feedId: frontendFeedId,
    categoryId: frontendCategoryId,
    title: "Indexing the DOM",
    titleHighlight: `${mark("Indexing")} the DOM`,
    summaryHighlight: `A frontend take on ${mark("postgres")}-style search indexes.`,
    itemUrl: "https://example.com/two",
    publishedAt: "2026-08-29T12:00:00.000Z",
    receivedAt: "2026-08-29T12:00:00.000Z",
    sourceTitle: "Frontend Weekly",
    iconUrl: null,
    hasContent: true,
    isRead: false,
  },
];

const navigationData = {
  categories: [
    {
      id: backendCategoryId,
      name: "Backend",
      unreadCount: 1,
      feeds: [
        {
          id: postgresFeedId,
          feedId: postgresFeedId,
          subscriptionId: "sub-1",
          title: "Planet Postgres",
          customTitle: null,
          unreadCount: 1,
          health: "active",
        },
      ],
    },
    {
      id: frontendCategoryId,
      name: "Frontend",
      unreadCount: 1,
      feeds: [
        {
          id: frontendFeedId,
          feedId: frontendFeedId,
          subscriptionId: "sub-2",
          title: "Frontend Weekly",
          customTitle: null,
          unreadCount: 1,
          health: "active",
        },
      ],
    },
  ],
  uncategorized: { feeds: [], unreadCount: 0 },
  total: { unreadCount: 2 },
  saved: { count: 0 },
};

/**
 * Answers search the way the server would: matching on the query, then narrowing by
 * whichever filters the client put in the input.
 */
function search(input: {
  query?: string;
  feedId?: string;
  categoryId?: string;
  from?: string;
  sort?: string;
}) {
  const query = (input.query ?? "").trim().toLowerCase();
  let matches = query
    ? results.filter(
        (result) =>
          result.title.toLowerCase().includes(query) ||
          result.summaryHighlight.toLowerCase().includes(query) ||
          // Stand-in for prefix matching on the word still being typed.
          result.title.toLowerCase().includes(query.slice(0, 5)),
      )
    : [];

  if (input.feedId) {
    matches = matches.filter((result) => result.feedId === input.feedId);
  }
  if (input.categoryId) {
    matches = matches.filter(
      (result) => result.categoryId === input.categoryId,
    );
  }
  if (input.from) {
    matches = matches.filter((result) => result.publishedAt >= input.from);
  }
  if (input.to) {
    // The server treats the end date as inclusive of the whole day.
    matches = matches.filter(
      (result) => result.publishedAt <= `${input.to}T23:59:59.999Z`,
    );
  }
  if (input.sort === "newest") {
    matches = [...matches].sort((left, right) =>
      right.publishedAt.localeCompare(left.publishedAt),
    );
  }

  return {
    items: matches,
    nextCursor: null,
    totalCount: matches.length,
    truncated: false,
  };
}

async function mockSearch(page: Page) {
  /** Every searchItems input the client sent, newest last. */
  const requests: Array<Parameters<typeof search>[0]> = [];

  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-search",
          userId: "user-search",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-search",
          name: "Search User",
          email: "search@example.com",
          emailVerified: true,
        },
      }),
    });
  });

  await page.route("**/trpc/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const procedures = url.pathname.split("/trpc/")[1]?.split(",") ?? [];
    const rawInput = url.searchParams.get("input");
    const inputs: Record<string, unknown> = rawInput
      ? JSON.parse(rawInput)
      : {};

    if (request.method() === "POST") {
      const body = JSON.parse(request.postData() ?? "{}");
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(
          procedures.map((_procedure, index) => ({
            result: {
              data: { itemId: body[String(index)]?.itemId, isRead: true },
            },
          })),
        ),
      });
      return;
    }

    const responses = procedures.map((procedure, index) => {
      // tRPC keys batched inputs by position, even when only one call is in flight.
      const input = inputs[String(index)] as
        | Parameters<typeof search>[0]
        | undefined;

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
      if (procedure === "ingestion.navigation") {
        return { result: { data: navigationData } };
      }
      if (procedure === "ingestion.searchItems") {
        requests.push(input ?? {});
        return { result: { data: search(input ?? {}) } };
      }
      if (procedure === "ingestion.items") {
        return {
          result: {
            data: { items: [], nextCursor: null, itemCount: 0, unreadCount: 0 },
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

  return requests;
}

const searchInput = "[data-search-input]";

/**
 * The visible result count. The curly quotes distinguish it from the screen-reader
 * live region, which announces the same tally in plain text.
 */
const resultCount = (page: Page) => page.getByText(/\d+ results? for “/);

test("slash reaches search from the dashboard and focuses the field", async ({
  page,
}) => {
  await mockSearch(page);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.keyboard.press("/");

  await expect(page).toHaveURL(/\/search/);
  await expect(page.locator(searchInput)).toBeFocused();
});

test("slash stays an ordinary character inside a text field", async ({
  page,
}) => {
  await mockSearch(page);
  await page.goto("/search");
  await expect(page.locator(searchInput)).toBeFocused();

  await page.locator(searchInput).fill("");
  await page.keyboard.type("a/b");

  await expect(page.locator(searchInput)).toHaveValue("a/b");
});

test("typing shows matches with the matched terms marked", async ({ page }) => {
  await mockSearch(page);
  await page.goto("/search");

  await page.locator(searchInput).fill("postgres");

  await expect(page).toHaveURL(/q=postgres/);
  await expect(
    page.getByRole("link", { name: /Tuning Postgres indexes/ }),
  ).toBeVisible();
  await expect(page.locator("mark").first()).toHaveText("Postgres");
  await expect(resultCount(page)).toHaveText(/^2 results for/);
});

test("each result carries its source and date", async ({ page }) => {
  await mockSearch(page);
  await page.goto("/search?q=postgres");

  const firstResult = page.getByRole("listitem").filter({
    has: page.getByRole("link", { name: /Tuning Postgres indexes/ }),
  });
  await expect(firstResult.getByText("Planet Postgres")).toBeVisible();
  await expect(firstResult.locator("time")).toBeVisible();
});

test("a category filter narrows the results and survives a reload", async ({
  page,
}) => {
  await mockSearch(page);
  await page.goto("/search?q=postgres");
  await expect(resultCount(page)).toHaveText(/^2 results for/);

  await page.getByRole("button", { name: /Any category/ }).click();
  await page.getByRole("menuitemradio", { name: "Backend" }).click();
  await page.keyboard.press("Escape");

  await expect(page).toHaveURL(new RegExp(`category=${backendCategoryId}`));
  await expect(resultCount(page)).toHaveText(/^1 result for/);
  await expect(
    page.getByRole("link", { name: /Indexing the DOM/ }),
  ).toBeHidden();

  await page.reload();
  await expect(page.locator(searchInput)).toHaveValue("postgres");
  await expect(resultCount(page)).toHaveText(/^1 result for/);
});

test("an active filter can be cleared from the chip", async ({ page }) => {
  await mockSearch(page);
  await page.goto(`/search?q=postgres&category=${backendCategoryId}`);
  await expect(resultCount(page)).toHaveText(/^1 result for/);

  await page
    .getByRole("button", { name: /Backend/ })
    .last()
    .click();

  await expect(page).not.toHaveURL(/category=/);
  await expect(resultCount(page)).toHaveText(/^2 results for/);
});

test("a date filter narrows to the chosen window", async ({ page }) => {
  await mockSearch(page);
  await page.goto("/search?q=postgres");

  await page.getByRole("button", { name: /Any time/ }).click();
  await page.getByRole("menuitemradio", { name: "Past year" }).click();
  await page.keyboard.press("Escape");

  await expect(page).toHaveURL(/date=1y/);
  // The trigger, not the chip or the menu item, all of which share the label.
  await expect(
    page.getByRole("button", { name: "Past year", exact: true }),
  ).toBeVisible();
});

test("results can be reordered by recency", async ({ page }) => {
  await mockSearch(page);
  await page.goto("/search?q=postgres");

  await page.getByRole("radio", { name: "Newest" }).click();

  await expect(page).toHaveURL(/sort=newest/);
  await expect(page.getByRole("radio", { name: "Newest" })).toBeChecked();
});

test("no results explains what to try and names the active filter", async ({
  page,
}) => {
  await mockSearch(page);
  await page.goto(`/search?q=nothingmatches&category=${backendCategoryId}`);

  await expect(page.getByText(/No results for/)).toBeVisible();
  await expect(page.getByText(/Check the spelling/)).toBeVisible();
  await expect(page.getByText(/also filtering by Backend/)).toBeVisible();

  await page.getByRole("button", { name: "Search without filters" }).click();
  await expect(page).not.toHaveURL(/category=/);
});

test("an empty query invites one instead of showing an error", async ({
  page,
}) => {
  await mockSearch(page);
  await page.goto("/search");

  await expect(page.getByText("Start typing to search")).toBeVisible();
});

test("the search page fits a small screen without sideways scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSearch(page);
  await page.goto("/search?q=postgres");

  await expect(resultCount(page)).toHaveText(/^2 results for/);
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
});

test("a malformed link still lands on a usable search page", async ({
  page,
}) => {
  await mockSearch(page);
  await page.goto("/search?q=postgres&sort=sideways&feed=not-a-uuid");

  await expect(page.locator(searchInput)).toHaveValue("postgres");
  await expect(resultCount(page)).toHaveText(/^2 results for/);
});

test("conflicting filters in a link fall back instead of erroring", async ({
  page,
}) => {
  await mockSearch(page);
  await page.goto(
    `/search?q=postgres&category=${backendCategoryId}&feed=${postgresFeedId}`,
  );

  // Two scopes at once is a combination the UI cannot produce, so both drop away
  // rather than taking the reader to an error page.
  await expect(resultCount(page)).toHaveText(/^2 results for/);
  await expect(page.getByText("Something went wrong")).toBeHidden();
  await expect(
    page.getByRole("button", { name: /Any category/ }),
  ).toBeVisible();
});

test("a backwards date range falls back to no range", async ({ page }) => {
  const requests = await mockSearch(page);
  await page.goto("/search?q=postgres&from=2026-12-01&to=2026-01-01");

  await expect(resultCount(page)).toHaveText(/^2 results for/);
  await expect(page.getByRole("button", { name: "Any time" })).toBeVisible();

  // Both bounds have to be gone from the request, not just the one the mock filters on.
  expect(requests.at(-1)?.from).toBeUndefined();
  expect(requests.at(-1)?.to).toBeUndefined();
});
