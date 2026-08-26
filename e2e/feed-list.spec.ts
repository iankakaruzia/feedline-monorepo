import { expect, test } from "@playwright/test";

test("dashboard is the all-items surface and links to feed management", async ({
  page,
}) => {
  const email = `feed-list-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Feed List User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "All Items" })).toBeVisible();
  await expect(page.getByText("Your reading desk is quiet")).toBeVisible();
  await page.getByRole("link", { name: "Manage feeds" }).click();
  await expect(page).toHaveURL(/\/feeds$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Feeds", exact: true }),
  ).toBeVisible();
});

test("a stale feed destination explains the empty scope and supports history", async ({
  page,
}) => {
  const email = `stale-feed-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Stale Feed User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/dashboard?feed=00000000-0000-4000-8000-000000000099");
  await expect(
    page.getByRole("heading", { name: "No items in This feed yet" }),
  ).toBeVisible();
  await expect(
    page.getByText("This feed is no longer available"),
  ).toBeVisible();
  await page.getByRole("link", { name: "View all items" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
