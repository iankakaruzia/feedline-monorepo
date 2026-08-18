import { afterEach, describe, expect, it, vi } from "vitest";

import { handleBackgroundTask } from "./background-tasks";

describe("auth background tasks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports rejected tasks without creating an unhandled rejection", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const unhandledRejection = vi.fn();
    process.on("unhandledRejection", unhandledRejection);

    try {
      handleBackgroundTask(Promise.reject(new Error("delivery failed")));
      await new Promise((resolve) => setImmediate(resolve));

      expect(report).toHaveBeenCalledWith("Better Auth background task failed");
      expect(unhandledRejection).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandledRejection);
    }
  });
});
