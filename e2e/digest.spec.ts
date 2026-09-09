import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

/**
 * The digest is stubbed at the tRPC boundary so these specs are about the
 * reader's side of it — what the page explains, what opening an article does,
 * and what it deliberately leaves unread — rather than about which articles the
 * selection picks. That rule is covered by `packages/api/src/digest.test.ts`.
 */

const frontendId = "00000000-0000-4000-8000-000000000001";
const designId = "00000000-0000-4000-8000-000000000002";

type MockState = {
  window: { start: string; end: string; reason: string };
  newItemCount: number;
  categoryCount: number;
  hasSubscriptions: boolean;
  sections: MockSection[];
  /** Every read-state change the page has asked for, in order. */
  readStateRequests: Array<{ itemId: string; isRead: boolean }>;
};

type MockSection = {
  categoryId: string | null;
  name: string;
  newItemCount: number;
  items: Array<ReturnType<typeof article>>;
};

let nextItemId = 0;

function article(title: string) {
  nextItemId += 1;
  return {
    id: `11111111-0000-4000-8000-00000000000${nextItemId}`,
    feedId: "22222222-0000-4000-8000-000000000001",
    title,
    summary: "An excerpt.",
    itemUrl: "https://example.test/article",
    publishedAt: "2026-09-08T09:00:00.000Z",
    receivedAt: "2026-09-08T09:00:00.000Z",
    sourceTitle: "Frontend Weekly",
    iconUrl: null,
    hasContent: false,
    isRead: false,
    isBookmarked: false,
  };
}

async function mockDigestRoutes(page: Page, state: MockState) {
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-digest",
          userId: "user-digest",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-digest",
          name: "Digest User",
          email: "digest@example.com",
          emailVerified: true,
          isAnonymous: state.window.reason === "guest",
        },
      }),
    });
  });

  await page.route("**/trpc/**", async (route) => {
    const url = new URL(route.request().url());
    const procedures = url.pathname.split("/trpc/")[1]?.split(",") ?? [];
    const rawInput =
      route.request().method() === "POST"
        ? route.request().postData()
        : url.searchParams.get("input");
    const input = rawInput
      ? (JSON.parse(rawInput) as Record<string, unknown>)
      : {};

    const responses = procedures.map((procedure, index) => {
      const entry = (input[String(index)] ?? {}) as Record<string, unknown>;

      if (procedure === "digest.get") {
        return {
          result: {
            data: {
              window: state.window,
              newItemCount: state.newItemCount,
              categoryCount: state.categoryCount,
              hasSubscriptions: state.hasSubscriptions,
              sections: state.sections,
            },
          },
        };
      }
      if (procedure === "ingestion.setItemReadState") {
        state.readStateRequests.push({
          itemId: entry.itemId as string,
          isRead: entry.isRead as boolean,
        });
        return { result: { data: { isRead: entry.isRead } } };
      }
      // The sidebar spec starts on /dashboard, which needs a page of its own.
      if (procedure === "ingestion.items") {
        return {
          result: {
            data: {
              items: [],
              nextCursor: null,
              itemCount: 0,
              unreadCount: 0,
            },
          },
        };
      }
      if (procedure === "ingestion.navigation") {
        return {
          result: {
            data: {
              categories: [],
              uncategorized: { itemCount: 0, unreadCount: 0, feeds: [] },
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

function createState(overrides: Partial<MockState> = {}): MockState {
  return {
    window: {
      start: "2026-09-07T18:14:00.000Z",
      end: "2026-09-08T18:00:00.000Z",
      reason: "previous-visit",
    },
    newItemCount: 34,
    categoryCount: 2,
    hasSubscriptions: true,
    sections: [
      {
        categoryId: frontendId,
        name: "Frontend",
        newItemCount: 31,
        items: [
          article("Container queries in practice"),
          article("View transitions"),
        ],
      },
      {
        categoryId: designId,
        name: "Design",
        newItemCount: 3,
        items: [article("Designing for density")],
      },
    ],
    readStateRequests: [],
    ...overrides,
  };
}

test.describe("the digest", () => {
  test("explains the window it covers and how it chose what to show", async ({
    page,
  }) => {
    await mockDigestRoutes(page, createState());
    await page.goto("/digest");

    await expect(
      page.getByRole("heading", { level: 1, name: "Digest" }),
    ).toBeVisible();
    await expect(
      page.getByText(/Everything that arrived since you were last here, /),
    ).toBeVisible();
    await expect(
      page.getByText("3 highlights from 34 new articles across 2 categories."),
    ).toBeVisible();

    await page.getByRole("group").getByText("Why these 3?").click();
    await expect(page.getByText(/equal share of the digest/)).toBeVisible();
  });

  test("groups articles by category and links out to the rest of each", async ({
    page,
  }) => {
    await mockDigestRoutes(page, createState());
    await page.goto("/digest");

    await expect(
      page.getByRole("heading", { level: 2, name: "Frontend" }),
    ).toBeVisible();
    await expect(page.getByText("2 of 31 new articles")).toBeVisible();
    await expect(page.getByText("1 of 3 new articles")).toBeVisible();

    await page.getByRole("link", { name: "See all 31 in Frontend" }).click();
    await expect(page).toHaveURL(new RegExp(`category=${frontendId}$`));
  });

  // Uncategorized is an absence, not a category, so the reading list has no
  // destination for it. The link says where it actually goes.
  test("does not promise an uncategorized destination that does not exist", async ({
    page,
  }) => {
    await mockDigestRoutes(
      page,
      createState({
        sections: [
          {
            categoryId: null,
            name: "Uncategorized",
            newItemCount: 3,
            items: [article("A feed with no category")],
          },
        ],
      }),
    );
    await page.goto("/digest");

    await expect(
      page.getByRole("heading", { level: 2, name: "Uncategorized" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /See all/ })).toHaveCount(0);

    await page.getByRole("link", { name: "Browse all items" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  // The acceptance criterion this covers: reaching the end of a digest is not
  // an instruction to mark 34 articles read.
  test("marks the article you open and nothing else", async ({ page }) => {
    const state = createState();
    const opened = state.sections[0]?.items[0];
    await mockDigestRoutes(page, state);
    await page.goto("/digest");

    await expect(
      page.getByRole("link", { name: "Container queries in practice" }),
    ).toBeVisible();
    expect(state.readStateRequests).toEqual([]);

    await page
      .getByRole("button", { name: /Mark .*Container queries in practice/ })
      .click();

    await expect(
      page.getByRole("status").filter({ hasText: "Item marked as read." }),
    ).toBeVisible();
    expect(state.readStateRequests).toEqual([
      { itemId: opened?.id, isRead: true },
    ]);
  });

  test("offers no way to mark the whole digest read", async ({ page }) => {
    await mockDigestRoutes(page, createState());
    await page.goto("/digest");

    await expect(
      page.getByRole("heading", { level: 2, name: "Frontend" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Mark all/ })).toHaveCount(0);
  });

  test("tells a first-time reader why the window is a day", async ({
    page,
  }) => {
    await mockDigestRoutes(
      page,
      createState({
        window: {
          start: "2026-09-07T18:00:00.000Z",
          end: "2026-09-08T18:00:00.000Z",
          reason: "first-visit",
        },
      }),
    );
    await page.goto("/digest");

    await expect(
      page.getByText("Everything that arrived in the last 24 hours."),
    ).toBeVisible();
    await expect(page.getByText(/This is your first visit/)).toBeVisible();
  });

  test("says nothing was missed rather than showing an empty page", async ({
    page,
  }) => {
    await mockDigestRoutes(
      page,
      createState({
        newItemCount: 0,
        categoryCount: 0,
        sections: [],
      }),
    );
    await page.goto("/digest");

    await expect(
      page.getByRole("heading", { name: "You missed nothing" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Browse all items" }),
    ).toBeVisible();
  });

  test("sends a reader who follows nothing to the feeds they could follow", async ({
    page,
  }) => {
    await mockDigestRoutes(
      page,
      createState({
        newItemCount: 0,
        categoryCount: 0,
        hasSubscriptions: false,
        sections: [],
      }),
    );
    await page.goto("/digest");

    await expect(
      page.getByRole("heading", { name: "Nothing to catch up on yet" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Follow some sites" }).click();
    await expect(page).toHaveURL(/\/welcome$/);
  });

  test("tells a guest that an account is what remembers their visits", async ({
    page,
  }) => {
    await mockDigestRoutes(
      page,
      createState({
        window: {
          start: "2026-09-07T18:00:00.000Z",
          end: "2026-09-08T18:00:00.000Z",
          reason: "guest",
        },
      }),
    );
    await page.goto("/digest");

    await expect(
      page.getByText("Everything that arrived in the last 24 hours."),
    ).toBeVisible();
    await expect(page.getByText(/browsing as a guest/)).toBeVisible();
  });

  test("is reachable from the sidebar", async ({ page }) => {
    await mockDigestRoutes(page, createState());
    await page.goto("/dashboard");

    await page
      .getByRole("navigation", { name: "Application" })
      .getByRole("link", { name: "Digest" })
      .click();

    await expect(page).toHaveURL(/\/digest$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Digest" }),
    ).toBeVisible();
  });
});
