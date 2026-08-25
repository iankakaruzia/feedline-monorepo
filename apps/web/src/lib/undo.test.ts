import { afterEach, describe, expect, it, vi } from "vitest";

import { scheduleUndoExpiration } from "./undo";

describe("undo expiration", () => {
  afterEach(() => vi.useRealTimers());

  it("cleans up a pending expiration when the undo item changes", () => {
    vi.useFakeTimers();
    const onExpire = vi.fn();
    const cleanup = scheduleUndoExpiration(
      new Date(Date.now() + 1_000),
      onExpire,
    );

    cleanup();
    vi.advanceTimersByTime(1_000);

    expect(onExpire).not.toHaveBeenCalled();
  });

  it("expires the undo item at its deadline", () => {
    vi.useFakeTimers();
    const onExpire = vi.fn();
    scheduleUndoExpiration(new Date(Date.now() + 1_000), onExpire);

    vi.advanceTimersByTime(999);
    expect(onExpire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onExpire).toHaveBeenCalledOnce();
  });
});
