import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

/** The password every spec signs up with, so sign-in can reuse it. */
export const TEST_PASSWORD = "correct horse battery staple";

/**
 * Signs up a fresh account and leaves the browser wherever sign-up sends it.
 *
 * A brand-new account has no feeds, so the dashboard sends it to onboarding.
 * Specs that are not about onboarding should use `signUpAndSkipOnboarding`
 * instead, which steps past it.
 */
export async function signUp(
  page: Page,
  { name, email }: { name: string; email: string },
) {
  await page.getByRole("button", { name: "Need an account? Sign Up" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign Up" }).click();
}

/**
 * Signs up and dismisses onboarding, landing on an intentionally empty
 * dashboard. Use this in specs that need an account but are testing something
 * else; onboarding itself is covered by e2e/onboarding.spec.ts.
 */
export async function signUpAndSkipOnboarding(
  page: Page,
  { name, email }: { name: string; email: string },
) {
  await signUp(page, { name, email });

  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
