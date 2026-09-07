import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const HIGHLIGHT_START = "\u0002";
const HIGHLIGHT_STOP = "\u0003";

const feedId = "00000000-0000-4000-8000-0000000000f1";
const postgresItemId = "00000000-0000-4000-8000-000000000001";
const frontendItemId = "00000000-0000-4000-8000-000000000002";
const unsavedItemId = "00000000-0000-4000-8000-000000000003";

const mark = (text: string) => `${HIGHLIGHT_START}${text}${HIGHLIGHT_STOP}`;

type Article = {
  id: string;
  feedId: string;
  title: string;
  summary: string;
  itemUrl: string | null;
  publishedAt: string;
  receivedAt: string;
  sourceTitle: string;
  iconUrl: null;
  hasContent: boolean;
  isRead: boolean;
};

/**
 * Save order and publication order are deliberately opposite, so a passing sort
 * assertion cannot be an accident of the other order.
 */
const articles: Article[] = [
  {
    id: postgresItemId,
    feedId,
    title: "Tuning Postgres indexes",
    summary: "A guide to indexing strategies for large tables.",
    itemUrl: "https://example.com/postgres",
    publishedAt: "2026-08-20T12:00:00.000Z",
    receivedAt: "2026-08-20T12:00:00.000Z",
    sourceTitle: "Planet Postgres",
    iconUrl: null,
    hasContent: true,
    isRead: false,
  },
  {
    id: frontendItemId,
    feedId,
    title: "Indexing the DOM",
    summary: "A frontend take on search.",
    itemUrl: "https://example.com/frontend",
    publishedAt: "2026-08-30T12:00:00.000Z",
    receivedAt: "2026-08-30T12:00:00.000Z",
    sourceTitle: "Frontend Weekly",
    iconUrl: null,
    hasContent: true,
    isRead: false,
  },
  {
    id: unsavedItemId,
    feedId,
    title: "Nothing saved about this one",
    summary: "Lives only in the item list.",
    itemUrl: "https://example.com/third",
    publishedAt: "2026-08-25T12:00:00.000Z",
    receivedAt: "2026-08-25T12:00:00.000Z",
    sourceTitle: "Planet Postgres",
    iconUrl: null,
    hasContent: true,
    isRead: false,
  },
];

const navigationData = (savedCount: number) => ({
  categories: [],
  uncategorized: {
    unreadCount: 3,
    feeds: [
      {
        id: feedId,
        feedId,
        subscriptionId: "sub-1",
        title: "Planet Postgres",
        customTitle: null,
        unreadCount: 3,
        health: "active",
      },
    ],
  },
  total: { unreadCount: 3 },
  saved: { count: savedCount },
});

/**
 * A stand-in for the saved list: the same rows the server would return, ordered by
 * whichever sort the client asked for and narrowed by the search term.
 */
function buildMock() {
  /** itemId -> the instant it was saved, mirroring the bookmark table. */
  const saved = new Map<string, string>([
    [postgresItemId, "2026-09-03T10:00:00.000Z"],
    [frontendItemId, "2026-09-02T10:00:00.000Z"],
  ]);
  /** Every setBookmark the client sent, so double clicks are observable. */
  const writes: Array<{ itemId: string; bookmarked: boolean }> = [];

  function listSaved(input: { sort?: string; query?: string } = {}) {
    const query = (input.query ?? "").trim().toLowerCase();
    const rows = articles.filter((article) => saved.has(article.id));
    const matches = query
      ? rows.filter(
          (article) =>
            article.title.toLowerCase().includes(query) ||
            article.summary.toLowerCase().includes(query) ||
            // Stand-in for prefix matching on the word still being typed.
            article.title.toLowerCase().includes(query.slice(0, 5)),
        )
      : rows;

    const ordered = [...matches].sort((left, right) =>
      input.sort === "published"
        ? right.publishedAt.localeCompare(left.publishedAt)
        : (saved.get(right.id) ?? "").localeCompare(saved.get(left.id) ?? ""),
    );

    return {
      items: ordered.map((article) => ({
        ...article,
        savedAt: saved.get(article.id) as string,
        isBookmarked: true,
        titleHighlight: query
          ? article.title.replace(new RegExp(query, "iu"), (found) =>
              mark(found),
            )
          : article.title,
        summaryHighlight: article.summary,
      })),
      nextCursor: null,
      savedCount: saved.size,
      matchCount: ordered.length,
    };
  }

  function listItems() {
    return {
      items: articles.map((article) => ({
        ...article,
        isBookmarked: saved.has(article.id),
      })),
      nextCursor: null,
      itemCount: articles.length,
      unreadCount: articles.length,
    };
  }

  return { saved, writes, listSaved, listItems };
}

async function mockSaved(page: Page) {
  const state = buildMock();

  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-saved",
          userId: "user-saved",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-saved",
          name: "Saved User",
          email: "saved@example.com",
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
          procedures.map((procedure, index) => {
            const input = body[String(index)] ?? {};
            if (procedure !== "ingestion.setBookmark") {
              return {
                result: { data: { itemId: input.itemId, isRead: true } },
              };
            }

            state.writes.push({
              itemId: input.itemId,
              bookmarked: input.bookmarked,
            });
            const previous = state.saved.get(input.itemId) ?? null;
            if (input.bookmarked) {
              state.saved.set(
                input.itemId,
                input.savedAt ?? new Date().toISOString(),
              );
            } else {
              state.saved.delete(input.itemId);
            }

            return {
              result: {
                data: {
                  itemId: input.itemId,
                  bookmarked: input.bookmarked,
                  savedAt: input.bookmarked
                    ? state.saved.get(input.itemId)
                    : previous,
                  savedCount: state.saved.size,
                },
              },
            };
          }),
        ),
      });
      return;
    }

    const responses = procedures.map((procedure, index) => {
      const input = inputs[String(index)] as
        | { sort?: string; query?: string }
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
        return { result: { data: navigationData(state.saved.size) } };
      }
      if (procedure === "ingestion.savedItems") {
        return { result: { data: state.listSaved(input ?? {}) } };
      }
      if (procedure === "ingestion.items") {
        return { result: { data: state.listItems() } };
      }
      if (procedure === "ingestion.item") {
        const requested = (input as { itemId?: string } | undefined)?.itemId;
        const article =
          articles.find((current) => current.id === requested) ?? articles[0];
        return {
          result: {
            data: {
              ...article,
              contentHtml: `<p>${article.summary}</p>`,
              author: null,
              sourceUrl: "https://example.com/feed.xml",
              isBookmarked: state.saved.has(article.id),
            },
          },
        };
      }
      if (procedure === "ingestion.itemNavigation") {
        return { result: { data: { previous: null, next: null } } };
      }
      return { result: { data: null } };
    });

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(responses),
    });
  });

  return state;
}

const savedList = (page: Page) =>
  page.getByRole("list", { name: "Saved items" });
const savedTitles = (page: Page) => savedList(page).getByRole("heading");

test("Saved is a top-level destination carrying its count", async ({
  page,
}) => {
  await mockSaved(page);
  await page.goto("/dashboard");

  const link = page.getByRole("link", { name: /^Saved/ });
  await expect(link).toBeVisible();
  await expect(link).toContainText("2");

  await link.click();

  await expect(page).toHaveURL(/\/saved/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Saved");
  await expect(page.getByText("2 saved")).toBeVisible();
});

test("saving from the feed list moves the item into Saved", async ({
  page,
}) => {
  await mockSaved(page);
  await page.goto("/dashboard");

  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Nothing saved about this one" });
  await row.getByRole("button", { name: /^Save / }).click();

  await expect(
    page.getByRole("status").filter({ hasText: "Saved to your reading list." }),
  ).toBeAttached();

  await page.getByRole("link", { name: /^Saved/ }).click();
  await expect(savedTitles(page)).toContainText([
    "Nothing saved about this one",
  ]);
});

test("clicking save twice in a row leaves exactly one saved copy", async ({
  page,
}) => {
  const state = await mockSaved(page);
  await page.goto("/dashboard");

  const button = page
    .getByRole("listitem")
    .filter({ hasText: "Nothing saved about this one" })
    .getByRole("button", { name: /^(Save|Remove) / });

  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  // A second press of what is now the remove control, then save it again.
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("link", { name: /^Saved/ }).click();

  await expect(
    savedList(page)
      .getByRole("listitem")
      .filter({ hasText: "Nothing saved about this one" }),
  ).toHaveCount(1);
  expect(state.saved.size).toBe(3);
});

test("removing from Saved is announced and can be undone in place", async ({
  page,
}) => {
  await mockSaved(page);
  await page.goto("/saved");

  // Newest save first: the Postgres piece leads.
  await expect(savedTitles(page)).toContainText([
    "Tuning Postgres indexes",
    "Indexing the DOM",
  ]);

  await savedList(page)
    .getByRole("listitem")
    .filter({ hasText: "Indexing the DOM" })
    .getByRole("button", { name: /^(Save|Remove) Indexing the DOM/ })
    .click();

  await expect(savedTitles(page)).toHaveCount(1);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Removed from your saved items." }),
  ).toBeAttached();

  await page.getByRole("button", { name: "Undo" }).click();

  // Restored to the place it held, not to the top of the list.
  await expect(savedTitles(page)).toContainText([
    "Tuning Postgres indexes",
    "Indexing the DOM",
  ]);
});

test("saved items sort by date saved or by date published", async ({
  page,
}) => {
  await mockSaved(page);
  await page.goto("/saved");

  // Saved most recently first.
  await expect(savedTitles(page)).toContainText([
    "Tuning Postgres indexes",
    "Indexing the DOM",
  ]);

  await page.getByRole("radio", { name: "Date published" }).click();

  await expect(page).toHaveURL(/sort=published/);
  await expect(
    page.getByRole("radio", { name: "Date published" }),
  ).toBeChecked();
  // Published most recently first, which is the opposite order.
  await expect(savedTitles(page)).toContainText([
    "Indexing the DOM",
    "Tuning Postgres indexes",
  ]);
});

test("searching within saved marks the term and reports the tally", async ({
  page,
}) => {
  await mockSaved(page);
  await page.goto("/saved");

  await page.locator("[data-search-input]").fill("postgres");

  await expect(page).toHaveURL(/q=postgres/);
  await expect(savedTitles(page)).toHaveCount(1);
  await expect(savedList(page).locator("mark")).toHaveText("Postgres");
  await expect(page.getByText("2 saved · 1 matching")).toBeVisible();
});

test("a search with no matches offers a way back to the whole list", async ({
  page,
}) => {
  await mockSaved(page);
  await page.goto("/saved");

  await page.locator("[data-search-input]").fill("kubernetes");

  await expect(
    page.getByRole("heading", { name: /No saved items match/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Show all saved items" }).click();

  await expect(savedTitles(page)).toHaveCount(2);
});

test("an empty saved list explains how to fill it", async ({ page }) => {
  const state = await mockSaved(page);
  state.saved.clear();
  await page.goto("/saved");

  await expect(
    page.getByRole("heading", { name: "Nothing saved yet" }),
  ).toBeVisible();
  await expect(page.getByText(/press s while reading/)).toBeVisible();
});

test("slash focuses the search field on the saved page", async ({ page }) => {
  await mockSaved(page);
  await page.goto("/saved");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.keyboard.press("/");

  await expect(page.locator("[data-search-input]")).toBeFocused();
});

test("s stays an ordinary character inside the search field", async ({
  page,
}) => {
  const state = await mockSaved(page);
  await page.goto("/saved");

  const input = page.locator("[data-search-input]");
  await input.click();
  await input.pressSequentially("s");

  await expect(input).toHaveValue("s");
  expect(state.writes).toHaveLength(0);
});

test("the reader saves the article it is showing, by button or by s", async ({
  page,
}) => {
  const state = await mockSaved(page);
  await page.goto(`/dashboard/articles/${unsavedItemId}`);

  // The reader's control shows a word and still names the article it acts on.
  const button = page.getByRole("button", {
    name: /^Saved? Nothing saved about this one$/,
  });
  await expect(button).toHaveAttribute("aria-pressed", "false");

  // aria-pressed flips optimistically, so the write is polled rather than read once.
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => state.saved.has(unsavedItemId)).toBe(true);

  await page.keyboard.press("s");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => state.saved.has(unsavedItemId)).toBe(false);

  await page.keyboard.press("s");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => state.saved.has(unsavedItemId)).toBe(true);
  await expect(
    page.getByRole("status").filter({ hasText: "Saved to your reading list." }),
  ).toBeAttached();
});

test("a saved article stays reachable and the sidebar count follows it", async ({
  page,
}) => {
  await mockSaved(page);
  await page.goto(`/dashboard/articles/${unsavedItemId}`);

  await expect(page.getByRole("link", { name: /^Saved/ })).toContainText("2");

  await page
    .getByRole("button", { name: "Save Nothing saved about this one" })
    .click();

  await expect(page.getByRole("link", { name: /^Saved/ })).toContainText("3");
});
