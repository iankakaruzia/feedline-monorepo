import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

/**
 * The keyboard is stubbed at the tRPC boundary so these specs are about what the
 * keys do to the page — where the cursor goes, what a shortcut presses, what the
 * overlays do to focus — rather than about the reads and writes underneath. Which
 * keystroke means what is settled in `apps/web/src/lib/shortcuts.test.ts`.
 */

const categoryId = "00000000-0000-4000-8000-0000000000c1";
const feedId = "00000000-0000-4000-8000-0000000000f1";

const titles = [
  "Compilers are getting incremental",
  "A second story to scan past",
  "Third time down the list",
  "Fourth, and still readable",
  "Fifth, below the fold",
  "Sixth, further still",
  "Seventh, well past the fold",
  "Eighth, near the end",
  "Ninth, almost there",
  "Tenth and last",
];

const items = titles.map((title, index) => ({
  id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  feedId,
  title,
  summary: "An excerpt long enough to give the row some height to scroll past.",
  itemUrl: `https://example.com/${index + 1}`,
  publishedAt: "2026-08-30T12:00:00.000Z",
  receivedAt: "2026-08-30T12:00:00.000Z",
  sourceTitle: "Example Journal",
  iconUrl: null,
  hasContent: true,
  isRead: false,
  isBookmarked: false,
}));

const navigationData = {
  categories: [
    {
      id: categoryId,
      name: "Engineering",
      unreadCount: items.length,
      feeds: [
        {
          subscriptionId: "00000000-0000-4000-8000-0000000000s1",
          id: feedId,
          feedId,
          title: "Example Journal",
          customTitle: null,
          unreadCount: items.length,
          health: "active",
        },
      ],
    },
  ],
  uncategorized: { feeds: [], unreadCount: 0 },
  total: { unreadCount: items.length },
  saved: { count: 0 },
};

type MockState = {
  readStateWrites: Array<{ itemId: string; isRead: boolean }>;
  bookmarkWrites: Array<{ itemId: string; bookmarked: boolean }>;
  /** Read state as the server would hold it, so a refetch agrees with the row. */
  read: Set<string>;
  saved: Set<string>;
  layout: string;
  revision: number;
};

async function mockDashboard(page: Page): Promise<MockState> {
  const state: MockState = {
    readStateWrites: [],
    bookmarkWrites: [],
    read: new Set(),
    saved: new Set(),
    layout: "standard",
    revision: 0,
  };

  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        session: {
          id: "session-keyboard",
          userId: "user-keyboard",
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        user: {
          id: "user-keyboard",
          name: "Keyboard User",
          email: "keyboard@example.com",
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
    onboardingCompletedAt: "2026-09-01T00:00:00.000Z",
  });

  await page.route("**/trpc/**", async (route) => {
    const request = route.request();
    const procedures =
      new URL(request.url()).pathname.split("/trpc/")[1]?.split(",") ?? [];
    const rawInput =
      request.method() === "POST"
        ? request.postData()
        : new URL(request.url()).searchParams.get("input");
    const body = rawInput ? JSON.parse(rawInput) : {};

    const responses = procedures.map((procedure, index) => {
      const input = body[String(index)] ?? {};

      switch (procedure) {
        case "preferences.get":
          return { result: { data: snapshot() } };
        case "preferences.update":
          state.layout = input.layout ?? state.layout;
          state.revision += 1;
          return { result: { data: snapshot() } };
        case "ingestion.navigation":
          return { result: { data: navigationData } };
        case "ingestion.items":
          return {
            result: {
              data: {
                items: items.map((item) => ({
                  ...item,
                  isRead: state.read.has(item.id),
                  isBookmarked: state.saved.has(item.id),
                })),
                nextCursor: null,
                itemCount: items.length,
                unreadCount: items.length - state.read.size,
              },
            },
          };
        case "ingestion.savedItems":
        case "ingestion.searchItems":
          return {
            result: {
              data: { items: [], nextCursor: null, totalCount: 0 },
            },
          };
        case "ingestion.subscriptions":
          return { result: { data: [] } };
        case "ingestion.item":
          return {
            result: {
              data: {
                ...items[0],
                contentHtml: "<p>The article body.</p>",
                author: "A. Writer",
                sourceUrl: "https://example.com/feed.xml",
              },
            },
          };
        case "ingestion.itemNavigation":
          return { result: { data: { previous: null, next: null } } };
        case "ingestion.setItemReadState":
          state.readStateWrites.push({
            itemId: input.itemId,
            isRead: input.isRead,
          });
          if (input.isRead) state.read.add(input.itemId);
          else state.read.delete(input.itemId);
          return {
            result: { data: { itemId: input.itemId, isRead: input.isRead } },
          };
        case "ingestion.setBookmark":
          state.bookmarkWrites.push({
            itemId: input.itemId,
            bookmarked: input.bookmarked,
          });
          if (input.bookmarked) state.saved.add(input.itemId);
          else state.saved.delete(input.itemId);
          return {
            result: {
              data: {
                itemId: input.itemId,
                bookmarked: input.bookmarked,
                savedAt: new Date().toISOString(),
                savedCount: state.saved.size,
              },
            },
          };
        default:
          return { result: { data: null } };
      }
    });

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(responses),
    });
  });

  return state;
}

/** The title of the row the cursor is on, read off whatever the browser focused. */
function cursorTitle(page: Page) {
  return page.evaluate(() => {
    const row = document.activeElement?.closest("[data-item-row]");
    return row?.querySelector("h2")?.textContent?.trim() ?? null;
  });
}

async function openDashboard(page: Page) {
  const state = await mockDashboard(page);
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: titles[0] })).toBeVisible();
  return state;
}

test.describe("moving through the list", () => {
  test("j and k walk the cursor and stop at both ends", async ({ page }) => {
    await openDashboard(page);

    await page.keyboard.press("j");
    expect(await cursorTitle(page)).toBe(titles[0]);

    await page.keyboard.press("j");
    await page.keyboard.press("j");
    expect(await cursorTitle(page)).toBe(titles[2]);

    await page.keyboard.press("k");
    expect(await cursorTitle(page)).toBe(titles[1]);

    // The first row is the floor: k there stays put rather than wrapping.
    await page.keyboard.press("k");
    await page.keyboard.press("k");
    expect(await cursorTitle(page)).toBe(titles[0]);

    for (let step = 0; step < titles.length + 3; step += 1) {
      await page.keyboard.press("j");
    }
    expect(await cursorTitle(page)).toBe(titles.at(-1));
  });

  test("the cursor is visible and scrolled into view", async ({ page }) => {
    await openDashboard(page);

    for (let step = 0; step < titles.length; step += 1) {
      await page.keyboard.press("j");
    }

    const lastRow = page.locator("[data-item-row]").last();
    await expect(lastRow).toBeFocused();
    await expect(lastRow).toBeInViewport();
  });

  test("pointing at a row moves the cursor there, and j carries on from it", async ({
    page,
  }) => {
    await openDashboard(page);

    await page
      .locator("[data-item-row]")
      .nth(3)
      .getByText("An excerpt long enough", { exact: false })
      .click();
    expect(await cursorTitle(page)).toBe(titles[3]);

    await page.keyboard.press("j");
    expect(await cursorTitle(page)).toBe(titles[4]);
  });

  test("Tab still reaches the controls inside the row the cursor is on", async ({
    page,
  }) => {
    await openDashboard(page);
    await page.keyboard.press("j");

    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: titles[0] })).toBeFocused();
  });
});

test.describe("acting on the item the cursor is on", () => {
  test("m marks it read, and again marks it unread", async ({ page }) => {
    const state = await openDashboard(page);

    await page.keyboard.press("j");
    await page.keyboard.press("m");
    await expect
      .poll(() => state.readStateWrites)
      .toEqual([{ itemId: items[0].id, isRead: true }]);

    await page.keyboard.press("m");
    await expect.poll(() => state.readStateWrites).toHaveLength(2);
    expect(state.readStateWrites[1]).toEqual({
      itemId: items[0].id,
      isRead: false,
    });
  });

  test("s saves it", async ({ page }) => {
    const state = await openDashboard(page);

    await page.keyboard.press("j");
    await page.keyboard.press("j");
    await page.keyboard.press("s");

    await expect
      .poll(() => state.bookmarkWrites)
      .toEqual([{ itemId: items[1].id, bookmarked: true }]);
  });

  test("o and Enter both open it", async ({ page }) => {
    await openDashboard(page);

    await page.keyboard.press("j");
    await page.keyboard.press("o");
    await expect(page).toHaveURL(new RegExp(`/articles/${items[0].id}`));

    // Coming back restores focus to the row that was opened, so the cursor is
    // where it was left rather than back at the top of the list.
    await page.goBack();
    await expect(page.getByRole("link", { name: titles[0] })).toBeVisible();
    expect(await cursorTitle(page)).toBe(titles[0]);

    await page.keyboard.press("j");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/articles/${items[1].id}`));
  });

  test("does nothing while no row holds the cursor", async ({ page }) => {
    const state = await openDashboard(page);

    await page.keyboard.press("m");
    await page.keyboard.press("s");

    await expect(page).toHaveURL(/\/dashboard$/);
    expect(state.readStateWrites).toHaveLength(0);
    expect(state.bookmarkWrites).toHaveLength(0);
  });
});

test.describe("going places", () => {
  test("g then h, s and f reach the three destinations", async ({ page }) => {
    await openDashboard(page);

    await page.keyboard.press("g");
    await page.keyboard.press("s");
    await expect(page).toHaveURL(/\/saved$/);

    await page.keyboard.press("g");
    await page.keyboard.press("f");
    await expect(page).toHaveURL(/\/feeds$/);

    await page.keyboard.press("g");
    await page.keyboard.press("h");
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("a sequence abandoned with Escape leaves the next key meaning itself", async ({
    page,
  }) => {
    const state = await openDashboard(page);
    await page.keyboard.press("j");

    await page.keyboard.press("g");
    await page.keyboard.press("Escape");
    await page.keyboard.press("s");

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect
      .poll(() => state.bookmarkWrites)
      .toEqual([{ itemId: items[0].id, bookmarked: true }]);
  });

  test("a sequence that times out leaves the next key meaning itself", async ({
    page,
  }) => {
    const state = await openDashboard(page);
    await page.keyboard.press("j");

    await page.keyboard.press("g");
    // PREFIX_TIMEOUT_MS is 1500; a beat past it and `g` is forgotten.
    await page.waitForTimeout(1700);
    await page.keyboard.press("s");

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect
      .poll(() => state.bookmarkWrites)
      .toEqual([{ itemId: items[0].id, bookmarked: true }]);
  });

  test("g followed by a key that completes nothing goes nowhere", async ({
    page,
  }) => {
    await openDashboard(page);

    await page.keyboard.press("g");
    await page.keyboard.press("j");

    await expect(page).toHaveURL(/\/dashboard$/);
    expect(await cursorTitle(page)).toBeNull();
  });

  test("slash reaches search from a page that has no search field", async ({
    page,
  }) => {
    await openDashboard(page);

    await page.keyboard.press("/");

    await expect(page).toHaveURL(/\/search$/);
    await expect(page.locator("[data-search-input]")).toBeFocused();
  });
});

test.describe("while typing", () => {
  test("the shortcut keys type themselves inside a text field", async ({
    page,
  }) => {
    const state = await openDashboard(page);
    await page.goto("/search");

    const input = page.locator("[data-search-input]");
    await input.click();
    await input.pressSequentially("jkoms/g");

    await expect(input).toHaveValue("jkoms/g");
    await expect(page).toHaveURL(/\/search/);
    expect(state.readStateWrites).toHaveLength(0);
    expect(state.bookmarkWrites).toHaveLength(0);
  });
});

test.describe("the shortcut overlay", () => {
  test("? opens it, lists the shortcuts, and gives focus back on Escape", async ({
    page,
  }) => {
    await openDashboard(page);
    await page.keyboard.press("j");

    await page.keyboard.press("?");

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Keyboard shortcuts" }),
    ).toBeVisible();
    await expect(dialog.getByText("Move to the next item")).toBeVisible();
    await expect(dialog.getByText("Go to saved items")).toBeVisible();
    await expect(dialog.getByText("Open the command palette")).toBeVisible();
    await expect(dialog.getByText(/screen reader/i)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    // Focus returns to the row it was taken from, so j carries on from there.
    expect(await cursorTitle(page)).toBe(titles[0]);
  });

  test("the list keys do nothing behind the open overlay", async ({ page }) => {
    const state = await openDashboard(page);
    await page.keyboard.press("j");
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog")).toBeVisible();

    await page.keyboard.press("j");
    await page.keyboard.press("m");

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(await cursorTitle(page)).toBe(titles[0]);

    // Pressing `m` now, with the overlay gone, is the control: waiting for the
    // write it produces gives the two presses behind the overlay every chance to
    // have produced one of their own. Exactly one write means they did not, and
    // it lands on the row the cursor never left.
    await page.keyboard.press("m");
    await expect
      .poll(() => state.readStateWrites)
      .toEqual([{ itemId: items[0].id, isRead: true }]);
  });

  // The iOS 26 symptom does not reproduce in Chromium: `main` is the scroll
  // container, so the body never scrolls and an absolute backdrop lands at the
  // origin either way. What can regress is the pair of rules — `absolute` tidied
  // back to `fixed`, or the body rule dropped as unused — so that is asserted
  // directly, alongside the coverage the pair exists to produce.
  test("its backdrop is absolute over a positioned body, and covers the viewport", async ({
    page,
  }) => {
    await openDashboard(page);
    await page.evaluate(() =>
      document.getElementById("main-content")?.scrollTo(0, 1200),
    );

    await page.keyboard.press("?");
    await expect(page.getByRole("dialog")).toBeVisible();

    const positions = await page.evaluate(() => {
      const element = document.querySelector('[data-slot="dialog-backdrop"]');
      return {
        backdrop: element ? getComputedStyle(element).position : "absent",
        body: getComputedStyle(document.body).position,
      };
    });
    expect(positions).toEqual({ backdrop: "absolute", body: "relative" });

    const backdrop = await page
      .locator('[data-slot="dialog-backdrop"]')
      .boundingBox();
    const viewport = page.viewportSize();
    if (!backdrop || !viewport)
      throw new Error("the backdrop is not on screen");

    // Four edges, not width and height: a viewport-sized backdrop sitting a
    // thousand pixels above the viewport covers nothing and measures perfectly.
    expect(backdrop.x).toBeLessThanOrEqual(0);
    expect(backdrop.y).toBeLessThanOrEqual(0);
    expect(backdrop.x + backdrop.width).toBeGreaterThanOrEqual(viewport.width);
    expect(backdrop.y + backdrop.height).toBeGreaterThanOrEqual(
      viewport.height,
    );
  });

  test("the header button opens the same overlay", async ({ page }) => {
    await openDashboard(page);

    await page.getByRole("button", { name: "Keyboard shortcuts" }).click();

    await expect(
      page.getByRole("dialog").getByRole("heading", {
        name: "Keyboard shortcuts",
      }),
    ).toBeVisible();
  });
});

test.describe("the command palette", () => {
  test("opens on the chord and goes where the highlighted row says", async ({
    page,
  }) => {
    await openDashboard(page);

    await page.keyboard.press("ControlOrMeta+k");

    const input = page.getByRole("combobox", {
      name: "Search for a destination or a setting",
    });
    await expect(input).toBeFocused();

    await input.fill("Saved");
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/\/saved$/);
  });

  test("reaches a feed and a category by name", async ({ page }) => {
    await openDashboard(page);

    await page.keyboard.press("ControlOrMeta+k");
    await page
      .getByRole("combobox", { name: "Search for a destination or a setting" })
      .fill("Example Journal");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`feed=${feedId}`));

    await page.keyboard.press("ControlOrMeta+k");
    await page
      .getByRole("combobox", { name: "Search for a destination or a setting" })
      .fill("Engineering");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`category=${categoryId}`));
  });

  test("changes the layout", async ({ page }) => {
    const state = await openDashboard(page);
    await expect(page.getByRole("radio", { name: "Standard" })).toBeChecked();

    await page.keyboard.press("ControlOrMeta+k");
    await page
      .getByRole("combobox", { name: "Search for a destination or a setting" })
      .fill("Compact");
    await page.keyboard.press("Enter");

    await expect.poll(() => state.layout).toBe("compact");
    await expect(page.getByRole("radio", { name: "Compact" })).toBeChecked();
  });

  test("says so when nothing matches", async ({ page }) => {
    await openDashboard(page);

    await page.keyboard.press("ControlOrMeta+k");
    await page
      .getByRole("combobox", { name: "Search for a destination or a setting" })
      .fill("zzzzzz");

    await expect(page.getByText("Nothing matches that.")).toBeVisible();
  });

  test("opens from inside a text field, where a bare letter would not", async ({
    page,
  }) => {
    await openDashboard(page);
    await page.goto("/search");
    const search = page.locator("[data-search-input]");
    await search.click();

    await page.keyboard.press("ControlOrMeta+k");

    await expect(
      page.getByRole("combobox", {
        name: "Search for a destination or a setting",
      }),
    ).toBeFocused();
  });

  test("Escape closes it and gives focus back to the row it was opened from", async ({
    page,
  }) => {
    await openDashboard(page);
    await page.keyboard.press("j");
    await page.keyboard.press("j");

    await page.keyboard.press("ControlOrMeta+k");
    await expect(
      page.getByRole("combobox", {
        name: "Search for a destination or a setting",
      }),
    ).toBeFocused();

    await page.keyboard.press("Escape");

    await expect(page.getByRole("dialog")).toBeHidden();
    expect(await cursorTitle(page)).toBe(titles[1]);
  });
});
