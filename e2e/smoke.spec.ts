import { expect, test } from "@playwright/test";

test("landing page explains Feedline and exposes both entry points", async ({
  page,
}) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", {
      name: "Your personalized front page for tech content",
    }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign Up" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Try as Guest" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "One place for what matters" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Read at your own pace" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Make it yours" }),
  ).toBeVisible();
  await expect(page).toHaveTitle("Feedline | Your front page for tech content");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("landing page stays usable across responsive widths", async ({ page }) => {
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    await expect(
      page.getByRole("heading", {
        name: "Your personalized front page for tech content",
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});
