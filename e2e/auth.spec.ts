import { expect, test } from "@playwright/test";

test("protected routes preserve a safe return destination after sign-up", async ({
  page,
}) => {
  const email = `return-${Date.now()}@example.com`;

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fdashboard$/);
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Return User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct horse battery staple");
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
  await page.getByLabel("Password").fill("correct horse battery staple");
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
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole("button", { name: "Sign In Return User" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await page.goto("/login?returnTo=%2Fdashboard");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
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
  await page.getByLabel("Password").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Welcome Browser User")).toBeVisible();

  await page.getByRole("button", { name: "Browser User" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
});

test("sign-in preserves email and exposes invalid credentials", async ({
  page,
}) => {
  const email = `missing-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("wrong password");
  await page
    .locator("#main-content")
    .getByRole("button", { name: "Sign In" })
    .click();

  await expect(page.getByRole("alert")).toContainText(
    "Invalid email or password",
  );
  await expect(page.getByLabel("Email")).toHaveValue(email);
});

test("duplicate sign-up shows a generic registration error", async ({
  page,
}) => {
  const email = `duplicate-browser-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("First Browser User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole("button", { name: "First Browser User" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Second Browser User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("another password");
  await page.getByRole("button", { name: "Sign Up" }).click();

  await expect(page.getByRole("alert")).toContainText("couldn't complete");
  await expect(page.getByRole("alert")).not.toContainText("already exists");
});
