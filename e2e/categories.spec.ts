import { expect, test } from "@playwright/test";

test("manages categories with keyboard-accessible controls", async ({
  page,
}) => {
  const email = `categories-${Date.now()}@example.com`;

  await page.goto("/login");
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill("Category User");
  await page.getByLabel("Email").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/feeds");

  await expect(page.getByLabel("New category name")).toHaveAttribute(
    "name",
    "categoryName",
  );
  await expect(page.getByLabel("New category name")).toHaveAttribute(
    "autocomplete",
    "off",
  );
  await page.getByLabel("New category name").fill("Reading");
  await page.getByRole("button", { name: "Create category" }).click();
  await expect(page.getByText("Reading", { exact: true })).toBeVisible();

  await page.getByLabel("Rename Reading").fill("Read later");
  await page.getByRole("button", { name: "Save name for Reading" }).click();
  await expect(page.getByText("Read later", { exact: true })).toBeVisible();

  await page.getByLabel("New category name").fill("Work");
  await page.getByRole("button", { name: "Create category" }).click();
  await page.getByRole("button", { name: "Move up Work" }).click();
  await expect(page.getByRole("status")).toContainText("Preferences saved");

  await page.getByRole("button", { name: "Delete Read later" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("10 minutes");
  await page.getByRole("dialog").press("Tab");
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.getByRole("dialog").press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "Confirm delete Read later" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Confirm delete Read later" }).click();
  const undoButton = page.getByRole("button", {
    name: "Undo deletion of Read later",
  });
  await expect(undoButton).toBeVisible();
  await expect(undoButton).toBeFocused();
  await page.getByRole("button", { name: "Delete Work" }).click();
  await page.getByRole("dialog").press("Escape");
  await expect(page.getByRole("button", { name: "Delete Work" })).toBeFocused();
  await undoButton.click();
  await expect(page.getByText("Read later", { exact: true })).toBeVisible();
});
