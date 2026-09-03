import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const categoryId = "00000000-0000-4000-8000-0000000000c1";

const items = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    feedId: "00000000-0000-4000-8000-0000000000f1",
    title: "Compilers are getting incremental",
    summary: "An excerpt that only the standard layout shows.",
    itemUrl: "https://example.com/one",
    publishedAt: "2026-08-30T12:00:00.000Z",
    receivedAt: "2026-08-30T12:00:00.000Z",
    sourceTitle: "Example Journal",
    iconUrl: null,
    hasContent: true,
    isRead: false,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    feedId: "00000000-0000-4000-8000-0000000000f2",
    title: "A second story to scan past",
    summary: "Another excerpt that only the standard layout shows.",
    itemUrl: "https://example.com/two",
    publishedAt: "2026-08-29T12:00:00.000Z",
    receivedAt: "2026-08-29T12:00:00.000Z",
    sourceTitle: "Second Source",
    iconUrl: null,
    hasContent: true,
    isRead: true,
  },
];

const article = {
  id: items[0].id,
  title: items[0].title,
  contentHtml: "<p>The article body, open beside the list.</p>",
  author: "A. Writer",
  itemUrl: items[0].itemUrl,
  publishedAt: items[0].publishedAt,
  receivedAt: items[0].receivedAt,
  sourceTitle: items[0].sourceTitle,
  sourceUrl: "https://example.com/feed.xml",
  iconUrl: null,
};

const navigationData = {
  categories: [
    {
      id: categoryId,
      name: "Engineering",
      unreadCount: 1,
      feeds: [
        {
          id: items[0].feedId,
          title: "Example Journal",
          unreadCount: 1,
          health: "active",
        },
      ],
    },
  ],
  uncategorized: { feeds: [], unreadCount: 0 },
  total: { unreadCount: 1 },
};

async function mockDashboard(page: Page, layout = "standard") {
  const state = { layout, revision: 0 };

  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-layouts",
          userId: "user-layouts",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-layouts",
          name: "Layout User",
          email: "layouts@example.com",
          emailVerified: true,
        },
      }),
    });
  });

  const snapshot = () => ({
    layout: state.layout,
    refreshInterval: 1800,
    timezone: "UTC",
    revision: state.revision,
    categories: [{ id: categoryId, name: "Engineering", position: 0 }],
  });

  await page.route("**/trpc/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const procedures = pathname.split("/trpc/")[1]?.split(",") ?? [];

    if (request.method() === "POST") {
      const body = JSON.parse(request.postData() ?? "{}");
      const responses = procedures.map((procedure, index) => {
        const input = body[String(index)] ?? {};
        if (procedure === "preferences.update") {
          state.layout = input.layout ?? state.layout;
          state.revision += 1;
          return { result: { data: snapshot() } };
        }
        return { result: { data: { itemId: input.itemId, isRead: true } } };
      });
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(responses),
      });
      return;
    }

    const responses = procedures.map((procedure) => {
      if (procedure === "preferences.get") {
        return { result: { data: snapshot() } };
      }
      if (procedure === "ingestion.navigation") {
        return { result: { data: navigationData } };
      }
      if (procedure === "ingestion.items") {
        return {
          result: {
            data: {
              items,
              nextCursor: null,
              itemCount: items.length,
              unreadCount: 1,
            },
          },
        };
      }
      if (procedure === "ingestion.item") {
        return { result: { data: article } };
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
}

async function chooseLayout(page: Page, label: string) {
  const radio = page.getByRole("radio", { name: label });
  await expect(radio).toBeEnabled();
  await radio.click();
  await expect(radio).toBeChecked();
}

async function expectNoHorizontalOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
}

const excerpt = "An excerpt that only the standard layout shows.";

test("standard is the default and compact trades metadata for density", async ({
  page,
}) => {
  await mockDashboard(page);
  await page.goto("/dashboard");

  await expect(page.getByRole("radio", { name: "Standard" })).toBeChecked();
  await expect(page.getByText(excerpt)).toBeVisible();

  await chooseLayout(page, "Compact");

  await expect(page.getByText(excerpt)).toHaveCount(0);
  await expect(page.getByText("Example Journal").first()).toBeVisible();
  await expect(page.getByRole("link", { name: items[0].title })).toBeVisible();
  await expect(page.getByRole("time").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Mark ${items[0].title} as read` }),
  ).toBeVisible();
});

test("the chosen layout survives a reload", async ({ page }) => {
  await mockDashboard(page);
  await page.goto("/dashboard");

  await chooseLayout(page, "Compact");
  await page.reload();

  await expect(page.getByRole("radio", { name: "Compact" })).toBeChecked();
  await expect(page.getByText(excerpt)).toHaveCount(0);
});

test("split shows list and reader together only on a wide window", async ({
  page,
}) => {
  await mockDashboard(page, "split");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard");

  await expect(page.getByRole("radio", { name: "Split" })).toBeChecked();
  await expect(
    page.getByRole("heading", { name: "Pick something to read" }),
  ).toBeVisible();

  await page.getByRole("link", { name: items[0].title }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: items[0].title }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to items" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("radio", { name: "Split" })).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(page.getByRole("link", { name: "Back to items" })).toBeVisible();

  await page.getByRole("link", { name: "Back to items" }).click();
  await expect(page.getByText("Split needs a wider window")).toBeVisible();
  await expect(page.getByText(excerpt)).toBeVisible();
  await expect(page.getByRole("radio", { name: "Split" })).toBeChecked();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByText("Split needs a wider window")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Pick something to read" }),
  ).toBeVisible();
});

test("switching layouts preserves the open article and the active filter", async ({
  page,
}) => {
  await mockDashboard(page, "split");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/dashboard?category=${categoryId}`);

  await page.getByRole("link", { name: items[0].title }).click();
  await expect(page).toHaveURL(new RegExp(`articles/${items[0].id}`));

  await page.getByRole("radio", { name: "Standard" }).click();
  await expect(page).toHaveURL(new RegExp(`articles/${items[0].id}`));
  await expect(page).toHaveURL(new RegExp(`category=${categoryId}`));
  await expect(
    page.getByRole("heading", { level: 1, name: items[0].title }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Back to items" }).click();
  await expect(page).toHaveURL(new RegExp(`category=${categoryId}`));
  await expect(
    page.getByRole("heading", { name: "Engineering" }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: "Standard" })).toBeChecked();
});

test("the layout switcher is operable from the keyboard alone", async ({
  page,
}) => {
  await mockDashboard(page);
  await page.goto("/dashboard");

  const standard = page.getByRole("radio", { name: "Standard" });
  await expect(standard).toBeEnabled();
  await standard.focus();
  await page.keyboard.press("ArrowRight");

  await expect(page.getByRole("radio", { name: "Compact" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Compact" })).toBeFocused();
});

for (const layout of ["Standard", "Compact", "Split"]) {
  test(`${layout} fits every breakpoint without horizontal scrolling`, async ({
    page,
  }) => {
    await mockDashboard(page);
    await page.goto("/dashboard");
    await chooseLayout(page, layout);

    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expectNoHorizontalOverflow(page);
    }
  });
}

test("a signed-up reader keeps the layout chosen on the dashboard", async ({
  page,
}) => {
  const email = `layouts-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Layout Persistence User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await chooseLayout(page, "Compact");
  await page.reload();
  await expect(page.getByRole("radio", { name: "Compact" })).toBeChecked();

  await page.goto("/feeds");
  await expect(page.getByLabel("Layout")).toHaveValue("compact");
});
