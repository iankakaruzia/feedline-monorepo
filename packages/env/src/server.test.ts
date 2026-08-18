import { afterEach, describe, expect, it, vi } from "vitest";

describe("server env contract", () => {
  afterEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it("accepts a valid test configuration", async () => {
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://postgres:password@127.0.0.1:5432/feedline-monorepo",
    );
    vi.stubEnv(
      "BETTER_AUTH_SECRET",
      "test-secret-with-at-least-32-characters!!",
    );
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
    vi.stubEnv("CORS_ORIGIN", "http://localhost:3001");
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("RESEND_FROM_EMAIL", "Feedline <auth@ikro.app>");
    vi.stubEnv("SKIP_ENV_VALIDATION", "");

    const { env } = await import("./server");

    expect(env.NODE_ENV).toBe("test");
    expect(env.DATABASE_URL).toContain("postgresql://");
    expect(env.BETTER_AUTH_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.RESEND_FROM_EMAIL).toBe("Feedline <auth@ikro.app>");
  });
});
