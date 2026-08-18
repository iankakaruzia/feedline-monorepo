import { defineConfig, devices } from "@playwright/test";

const isCi = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  workers: isCi ? 1 : undefined,
  reporter: isCi ? "github" : "list",
  use: {
    baseURL: "http://localhost:3001",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: isCi ? "pnpm --filter server start" : "pnpm --filter server dev",
      url: "http://localhost:3000/",
      reuseExistingServer: !isCi,
      timeout: 120_000,
      env: {
        ...process.env,
        DATABASE_URL:
          process.env.DATABASE_URL ??
          "postgresql://postgres:password@127.0.0.1:5432/feedline-monorepo",
        BETTER_AUTH_SECRET:
          process.env.BETTER_AUTH_SECRET ??
          "test-secret-with-at-least-32-characters!!",
        BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
        CORS_ORIGIN: process.env.CORS_ORIGIN ?? "http://localhost:3001",
        NODE_ENV: process.env.NODE_ENV ?? "test",
        RESEND_API_KEY: process.env.RESEND_API_KEY ?? "re_test_key",
        RESEND_FROM_EMAIL:
          process.env.RESEND_FROM_EMAIL ?? "Feedline <auth@ikro.app>",
      },
    },
    {
      command: isCi
        ? "pnpm --filter web exec vite preview --host 127.0.0.1 --port 3001"
        : "pnpm --filter web dev",
      url: "http://localhost:3001/",
      reuseExistingServer: !isCi,
      timeout: 120_000,
      env: {
        ...process.env,
        VITE_SERVER_URL: process.env.VITE_SERVER_URL ?? "http://localhost:3000",
      },
    },
  ],
});
