import { describe, expect, it, vi } from "vitest";

import { createGuestRefreshScheduler } from "./guest-refresh";

describe("guest refresh scheduler", () => {
  it("coalesces refreshes while one guest refresh is running", async () => {
    let resolveRefresh: (() => void) | undefined;
    let finished = false;
    const refresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRefresh = () => {
            finished = true;
            resolve();
          };
        }),
    );
    const schedule = createGuestRefreshScheduler(refresh);

    schedule(["feed-1"]);
    schedule(["feed-1"]);
    expect(refresh).toHaveBeenCalledTimes(1);

    resolveRefresh?.();
    await vi.waitFor(() => expect(finished).toBe(true));
    await Promise.resolve();

    schedule(["feed-1"]);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
