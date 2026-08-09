import { expect, test } from "@playwright/test";

test("landing page loads and shows API status", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "API Status" })).toBeVisible();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible({
    timeout: 15_000,
  });
});
