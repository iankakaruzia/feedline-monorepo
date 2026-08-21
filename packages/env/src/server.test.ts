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
    expect(env.FEED_FETCH_TIMEOUT_MS).toBe(10_000);
    expect(env.FEED_FETCH_MAX_RESPONSE_BYTES).toBe(2_097_152);
    expect(env.FEED_FETCH_MAX_REDIRECTS).toBe(5);
    expect(env.FEED_FETCH_GLOBAL_CONCURRENCY).toBe(4);
    expect(env.FEED_FETCH_ORIGIN_CONCURRENCY).toBe(1);
  });

  it("coerces configured fetch limits to positive integers", async () => {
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
    vi.stubEnv("FEED_FETCH_TIMEOUT_MS", "7000");
    vi.stubEnv("FEED_FETCH_MAX_RESPONSE_BYTES", "1048576");
    vi.stubEnv("FEED_FETCH_MAX_REDIRECTS", "3");
    vi.stubEnv("FEED_FETCH_GLOBAL_CONCURRENCY", "8");
    vi.stubEnv("FEED_FETCH_ORIGIN_CONCURRENCY", "2");

    const { env } = await import("./server");

    expect(env.FEED_FETCH_TIMEOUT_MS).toBe(7000);
    expect(env.FEED_FETCH_MAX_RESPONSE_BYTES).toBe(1048576);
    expect(env.FEED_FETCH_MAX_REDIRECTS).toBe(3);
    expect(env.FEED_FETCH_GLOBAL_CONCURRENCY).toBe(8);
    expect(env.FEED_FETCH_ORIGIN_CONCURRENCY).toBe(2);
  });

  it("rejects a fractional response-size limit", async () => {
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
    vi.stubEnv("FEED_FETCH_MAX_RESPONSE_BYTES", "1.5");

    await expect(import("./server")).rejects.toThrow();
  });

  it("rejects a non-positive timeout limit", async () => {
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
    vi.stubEnv("FEED_FETCH_TIMEOUT_MS", "0");

    await expect(import("./server")).rejects.toThrow();
  });

  it("rejects a timeout limit above its safe bound", async () => {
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
    vi.stubEnv("FEED_FETCH_TIMEOUT_MS", "120001");

    await expect(import("./server")).rejects.toThrow();
  });
});
