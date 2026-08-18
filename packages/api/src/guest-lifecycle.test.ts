import { describe, expect, it } from "vitest";

import { guestExpiryCutoff } from "./guest-expiry";

describe("guest lifecycle", () => {
  it("expires guests 24 hours before the supplied current time", () => {
    const now = new Date("2026-08-18T12:00:00.000Z");

    expect(guestExpiryCutoff(now)).toEqual(
      new Date("2026-08-17T12:00:00.000Z"),
    );
  });
});
