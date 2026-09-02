import { expect, type Page, test } from "@playwright/test";

async function guestOwnerId(page: Page) {
  return page.evaluate(async () => {
    const response = await fetch("http://localhost:3000/trpc/privateData", {
      credentials: "include",
    });
    const body = (await response.json()) as {
      result: { data: { ownerId: string } };
    };
    return body.result.data.ownerId;
  });
}

test("guest mode resumes, isolates, and rotates sessions", async ({
  browser,
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try as Guest" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const firstOwner = await guestOwnerId(page);

  await page.reload();
  expect(await guestOwnerId(page)).toBe(firstOwner);

  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  await secondPage.goto("/");
  await secondPage.getByRole("button", { name: "Try as Guest" }).click();
  await expect(secondPage).toHaveURL(/\/dashboard$/);
  expect(await guestOwnerId(secondPage)).not.toBe(firstOwner);

  await page.getByRole("button", { name: "Anonymous" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("button", { name: "Try as Guest" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(await guestOwnerId(page)).not.toBe(firstOwner);

  await secondContext.close();
});

test("protected routes preserve a safe return destination after sign-up", async ({
  page,
}) => {
  const email = `return-${Date.now()}@example.com`;

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fdashboard$/);
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Return User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
});

test("unsafe return destinations fall back to the dashboard", async ({
  page,
}) => {
  const email = `safe-return-${Date.now()}@example.com`;

  await page.goto("/login?returnTo=https%3A%2F%2Fattacker.example");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Safe Return User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
});

test("sign-in preserves a safe return destination", async ({ page }) => {
  const email = `sign-in-return-${Date.now()}@example.com`;
  const password = "correct horse battery staple";

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Sign In Return User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const userMenu = page.getByRole("button", { name: "Sign In Return User" });
  await userMenu.press("Enter");
  const signOut = page.getByRole("menuitem", { name: "Sign Out" });
  await expect(signOut).toBeVisible();
  await Promise.all([page.waitForURL(/\/$/), signOut.press("Enter")]);
  await page.goto("/login?returnTo=%2Fdashboard");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .locator("#main-content")
    .getByRole("button", { name: "Sign In" })
    .click();

  await expect(page).toHaveURL(/\/dashboard$/);
});

test("malformed return destinations still render the login form", async ({
  page,
}) => {
  await page.goto("/login?returnTo=true");

  await expect(
    page.getByRole("heading", { name: "Welcome Back" }),
  ).toBeVisible();
});

test("sign-up persists the session through refresh and sign-out returns home", async ({
  page,
}) => {
  const email = `browser-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Browser User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "All Items" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "All Items" })).toBeVisible();

  await page.getByRole("button", { name: "Browser User" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
});

test("authenticated pages expose the application shell and active location", async ({
  page,
}) => {
  const email = `shell-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Shell User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();

  await expect(
    page.getByRole("complementary").getByText("Feedline", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("complementary")).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Application" }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Application" }).getByRole("link", {
      name: "All Items",
      exact: true,
    }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("main")).toContainText("All Items");
  await page.getByRole("link", { name: "Feeds", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Feeds", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Skip to main content" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("desktop sidebar can collapse without removing navigation", async ({
  page,
}) => {
  const email = `shell-collapse-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Collapse User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();

  const sidebar = page.getByRole("complementary");
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  await expect(
    page.getByRole("navigation", { name: "Application" }).getByRole("link", {
      name: "All Items",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Expand sidebar" }),
  ).toBeVisible();
});

test("mobile navigation is disclosed from a labeled menu button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const email = `shell-mobile-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Mobile User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();

  const menuButton = page.getByRole("button", { name: /navigation/ });
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByRole("navigation", { name: "Application" }),
  ).toBeHidden();
  await menuButton.click();
  await expect(menuButton).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByRole("navigation", { name: "Application" }),
  ).toBeVisible();
  await expect(page.getByRole("complementary")).toHaveCSS(
    "flex-direction",
    "column",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
});

test("dashboard preferences persist through reload and announce success", async ({
  page,
}) => {
  const email = `dashboard-preferences-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Preference Browser User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/feeds");

  await page.getByLabel("Layout").selectOption("split");
  await expect(page.getByRole("status")).toContainText("Preferences saved");
  await page.getByLabel("Timezone").selectOption("America/Los_Angeles");
  await expect(page.getByRole("status")).toContainText("Preferences saved");

  await page.reload();
  await expect(page.getByLabel("Layout")).toHaveValue("split");
  await expect(page.getByLabel("Timezone")).toHaveValue("America/Los_Angeles");
});

test("dashboard preferences reconcile changes made in another tab", async ({
  page,
}) => {
  const email = `dashboard-tabs-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Preference Tabs User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/feeds");

  const secondTab = await page.context().newPage();
  await secondTab.goto("/feeds");
  await expect(secondTab.getByLabel("Layout")).toHaveValue("comfortable");

  await page.getByLabel("Layout").selectOption("compact");
  await expect(secondTab.getByRole("status")).toContainText(
    "Preferences changed in another tab or device",
  );
  await expect(secondTab.getByLabel("Layout")).toHaveValue("compact");
  await secondTab.close();
});

test("dashboard preferences roll back offline failures and support retry", async ({
  page,
}) => {
  const email = `dashboard-offline-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Preference Offline User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/feeds");

  await page.route("**/trpc/preferences.update*", (route) => route.abort());
  await page.getByLabel("Layout").selectOption("split");
  await expect(page.getByRole("status")).toContainText(
    "Previous values were restored",
  );
  await expect(page.getByLabel("Layout")).toHaveValue("comfortable");

  await page.unroute("**/trpc/preferences.update*");
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByRole("status")).toContainText("Preferences saved");
  await expect(page.getByLabel("Layout")).toHaveValue("split");
});

test("sign-in preserves email and exposes invalid credentials", async ({
  page,
}) => {
  const email = `missing-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("wrong password");
  await page
    .locator("#main-content")
    .getByRole("button", { name: "Sign In" })
    .click();

  await expect(page.getByRole("alert")).toContainText(
    "Invalid email or password",
  );
  await expect(page.getByLabel("Email")).toHaveValue(email);
});

test("password reset request avoids account enumeration", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(`unknown-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Send reset instructions" }).click();

  await expect(
    page.getByRole("heading", { name: "Check your email" }),
  ).toBeVisible();
  await expect(
    page.getByText(/If an account matches that email/),
  ).toBeVisible();
});

test("invalid password reset links explain how to recover", async ({
  page,
}) => {
  await page.goto("/reset-password?error=INVALID_TOKEN");

  await expect(
    page.getByRole("heading", { name: "This reset link is not valid" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Request a new link" }),
  ).toBeVisible();
});

test("signing out in one tab invalidates another tab", async ({ browser }) => {
  const context = await browser.newContext();
  const firstTab = await context.newPage();
  const secondTab = await context.newPage();
  const email = `multi-tab-${Date.now()}@example.com`;
  const password = "correct horse battery staple";

  await firstTab.goto("/login");
  await firstTab
    .getByRole("button", { name: "Need an account? Sign Up" })
    .click();
  await firstTab.getByLabel("Name").fill("Multi Tab User");
  await firstTab.getByLabel("Email").fill(email);
  await firstTab.getByLabel("Password", { exact: true }).fill(password);
  await firstTab.getByRole("button", { name: "Sign Up" }).click();
  await expect(firstTab).toHaveURL(/\/dashboard$/);

  await secondTab.goto("/dashboard");
  await expect(
    secondTab.getByRole("heading", { name: "All Items" }),
  ).toBeVisible();
  await firstTab.getByRole("button", { name: "Multi Tab User" }).click();
  await firstTab.getByRole("menuitem", { name: "Sign Out" }).click();

  await secondTab.reload();
  await expect(secondTab).toHaveURL(/\/login\?returnTo=/);
  await context.close();
});

test("duplicate sign-up shows a generic registration error", async ({
  page,
}) => {
  const email = `duplicate-browser-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("First Browser User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole("button", { name: "First Browser User" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Second Browser User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("another password");
  await page.getByRole("button", { name: "Sign Up" }).click();

  await expect(page.getByRole("alert")).toContainText("couldn't complete");
  await expect(page.getByRole("alert")).not.toContainText("already exists");
});
