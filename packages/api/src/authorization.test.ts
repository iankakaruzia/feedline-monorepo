import { describe, expect, it } from "vitest";

import { getAuthorizationContext, isSafeReturnPath } from "./authorization";

describe("authorization context", () => {
  it("derives ownership from a registered session user", () => {
    expect(
      getAuthorizationContext({
        user: { id: "registered-user", isAnonymous: false },
      }),
    ).toEqual({ ownerId: "registered-user", isGuest: false });
  });

  it("keeps guest ownership scoped to the guest user", () => {
    expect(
      getAuthorizationContext({
        user: { id: "guest-user", isAnonymous: true },
      }),
    ).toEqual({ ownerId: "guest-user", isGuest: true });
  });

  it("does not create authorization context without a session", () => {
    expect(getAuthorizationContext(null)).toBeNull();
  });
});

describe("return path validation", () => {
  it.each(["/dashboard", "/dashboard?category=frontend", "/dashboard#saved"])(
    "accepts same-origin relative path %s",
    (path) => {
      expect(isSafeReturnPath(path)).toBe(true);
    },
  );

  it.each([
    "https://attacker.example/steal",
    "//attacker.example/steal",
    "javascript:alert(1)",
    "dashboard",
    "",
    "/\\attacker.example",
    "/dashboard\u0000",
    "/dashboard\u007f",
  ])("rejects unsafe return path %s", (path) => {
    expect(isSafeReturnPath(path)).toBe(false);
  });
});
