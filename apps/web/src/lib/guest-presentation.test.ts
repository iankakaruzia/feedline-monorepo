import { describe, expect, it } from "vitest";
import { getGuestPresentation } from "./guest-presentation";

describe("guest presentation", () => {
  it("labels explicitly anonymous sessions as guests", () => {
    expect(getGuestPresentation({ id: "guest", isAnonymous: true })).toEqual({
      isGuest: true,
      label: "Guest",
    });
  });

  it("uses the account name for registered sessions", () => {
    expect(getGuestPresentation({ id: "user", name: "Ada" })).toEqual({
      isGuest: false,
      label: "Ada",
    });
  });

  it("does not infer guest status from the account name", () => {
    expect(getGuestPresentation({ id: "user", name: "Guest" })).toEqual({
      isGuest: false,
      label: "Guest",
    });
  });
});
