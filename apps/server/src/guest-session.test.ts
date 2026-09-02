import { describe, expect, it } from "vitest";

import {
  guestEntryDecision,
  stripPersistentCookieAttributes,
} from "./guest-session";

describe("guest session helpers", () => {
  it("removes persistent cookie attributes without changing security attributes", () => {
    expect(
      stripPersistentCookieAttributes(
        "better-auth.session_token=token; Max-Age=2592000; Path=/; Expires=Wed, 30 Sep 2026 12:00:00 GMT; HttpOnly; SameSite=Lax",
      ),
    ).toBe("better-auth.session_token=token; Path=/; HttpOnly; SameSite=Lax");
  });

  it.each([
    [undefined, "create"],
    [null, "create"],
    [{ user: { isAnonymous: true } }, "resume"],
    [{ user: { isAnonymous: false } }, "reject-authenticated"],
  ])("chooses %s for %o", (session, expected) => {
    expect(guestEntryDecision(session as never)).toBe(expected);
  });
});
