import { expect, test } from "@playwright/test";
import { signUpAndSkipOnboarding } from "./support/accounts";

test("dashboard is the all-items surface and links to feed management", async ({
  page,
}) => {
  const email = `feed-list-${Date.now()}@example.com`;

  await page.goto("/login");
  await signUpAndSkipOnboarding(page, {
    name: "Feed List User",
    email,
  });

  await expect(page.getByRole("heading", { name: "All Items" })).toBeVisible();
  // A reader with nothing subscribed is told why, and offered both paths out.
  await expect(page.getByText("Your reading desk is quiet")).toBeVisible();
  await expect(page.getByText(/not following anything yet/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Choose starter feeds" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Add a feed" }).click();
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
  await signUpAndSkipOnboarding(page, {
    name: "Stale Feed User",
    email,
  });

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
