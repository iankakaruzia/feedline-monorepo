import { describe, expect, it } from "vitest";

import { retryStatusMessage } from "./refresh-status";

describe("retry status", () => {
  it("announces when a refresh is already running", () => {
    expect(retryStatusMessage({ inProgress: true })).toBe(
      "A feed refresh is already in progress.",
    );
  });

  it("announces newly queued retries", () => {
    expect(retryStatusMessage({ inProgress: false })).toBe(
      "Feed retry queued. The feed will be checked in the background.",
    );
  });
});
