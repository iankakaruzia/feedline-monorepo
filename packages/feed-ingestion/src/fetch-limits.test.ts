import { describe, expect, it } from "vitest";

import { createFetchLimiter } from "./fetch-limits.js";

describe("feed fetch limits", () => {
  it("enforces the global concurrency limit", () => {
    const limiter = createFetchLimiter({
      globalConcurrency: 2,
      originConcurrency: 2,
    });

    const first = limiter.tryAcquire("https://one.example");
    const second = limiter.tryAcquire("https://two.example");
    const third = limiter.tryAcquire("https://three.example");

    expect(first).toEqual(expect.any(Function));
    expect(second).toEqual(expect.any(Function));
    expect(third).toBeNull();

    first?.();
    expect(limiter.tryAcquire("https://three.example")).toEqual(
      expect.any(Function),
    );
  });

  it("enforces the per-origin concurrency limit independently", () => {
    const limiter = createFetchLimiter({
      globalConcurrency: 3,
      originConcurrency: 1,
    });

    const first = limiter.tryAcquire("https://feeds.example");
    const blocked = limiter.tryAcquire("https://feeds.example");
    const otherOrigin = limiter.tryAcquire("https://other.example");

    expect(first).toEqual(expect.any(Function));
    expect(blocked).toBeNull();
    expect(otherOrigin).toEqual(expect.any(Function));

    first?.();
    expect(limiter.tryAcquire("https://feeds.example")).toEqual(
      expect.any(Function),
    );
  });

  it("releases the global permit when the origin limit blocks acquisition", () => {
    const limiter = createFetchLimiter({
      globalConcurrency: 2,
      originConcurrency: 1,
    });

    const first = limiter.tryAcquire("https://feeds.example");
    const blocked = limiter.tryAcquire("https://feeds.example");
    const otherOrigin = limiter.tryAcquire("https://other.example");

    expect(first).toEqual(expect.any(Function));
    expect(blocked).toBeNull();
    expect(otherOrigin).toEqual(expect.any(Function));

    first?.();
    otherOrigin?.();
  });
});
