import { afterEach, describe, expect, it, vi } from "vitest";

import { handleBackgroundTask } from "./background-tasks";

describe("auth background tasks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports rejected tasks without creating an unhandled rejection", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const task = Promise.reject(new Error("delivery failed"));

    handleBackgroundTask(task);
    await task.catch(() => {});
    await Promise.resolve();

    expect(report).toHaveBeenCalledWith("Better Auth background task failed");
  });
});
