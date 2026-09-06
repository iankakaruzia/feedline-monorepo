import { describe, expect, it } from "vitest";
import {
  getGuestHealthStatus,
  getGuestPresentation,
  getGuestSubscriptionsStatus,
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

  it("falls back to a readable label when the account name is blank", () => {
    expect(getGuestPresentation({ id: "user", name: "  " })).toEqual({
      isGuest: false,
      label: "Account",
    });
    expect(getGuestPresentation({ id: "user", name: null })).toEqual({
      isGuest: false,
      label: "Account",
    });
  });

  it("trims surrounding whitespace from the account name", () => {
    expect(getGuestPresentation({ id: "user", name: "  Ada  " })).toEqual({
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

describe("guest curated feed list status", () => {
  it("announces loading before any data arrives", () => {
    expect(
      getGuestSubscriptionsStatus({
        isError: false,
        isPending: true,
        subscriptionCount: undefined,
      }),
    ).toEqual({
      ariaLive: "polite",
      kind: "loading",
      message: "Loading curated feeds…",
      role: "status",
    });
  });

  it("reports a failed load", () => {
    expect(
      getGuestSubscriptionsStatus({
        isError: true,
        isPending: false,
        subscriptionCount: undefined,
      }),
    ).toEqual({
      kind: "error",
      message: "Unable to load curated feeds. Try again.",
      role: "alert",
    });
  });

  it("explains an empty curated collection instead of rendering nothing", () => {
    expect(
      getGuestSubscriptionsStatus({
        isError: false,
        isPending: false,
        subscriptionCount: 0,
      }),
    ).toEqual({
      kind: "empty",
      message:
        "No curated feeds are available right now. Create an account to add your own feeds.",
    });
  });

  it("reports a ready list when feeds are present", () => {
    expect(
      getGuestSubscriptionsStatus({
        isError: false,
        isPending: false,
        subscriptionCount: 19,
      }),
    ).toEqual({ kind: "ready" });
  });
});
