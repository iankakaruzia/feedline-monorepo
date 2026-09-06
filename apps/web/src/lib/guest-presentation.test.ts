import { describe, expect, it } from "vitest";
import {
  getGuestHealthStatus,
  getGuestPresentation,
} from "./guest-presentation";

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

describe("guest feed health status", () => {
  it("provides an accessible loading message", () => {
    expect(getGuestHealthStatus({ isError: false, isPending: true })).toEqual({
      ariaLive: "polite",
      kind: "loading",
      message: "Loading feed health…",
      role: "status",
    });
  });

  it("provides an actionable error message", () => {
    expect(getGuestHealthStatus({ isError: true, isPending: false })).toEqual({
      actionLabel: "Try again",
      kind: "error",
      message: "Unable to load feed health.",
      role: "alert",
    });
  });
});
