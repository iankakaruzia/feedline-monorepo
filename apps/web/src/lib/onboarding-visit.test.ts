import { describe, expect, it } from "vitest";

import {
  markOnboardingOffered,
  wasOnboardingOffered,
} from "./onboarding-visit";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

function throwingStorage() {
  return {
    getItem: () => {
      throw new Error("storage disabled");
    },
    setItem: () => {
      throw new Error("storage disabled");
    },
  };
}

describe("onboarding visit", () => {
  it("has not been offered before it is marked", () => {
    const storage = memoryStorage();
    expect(wasOnboardingOffered("owner-a", storage)).toBe(false);
  });

  it("remembers that it was offered", () => {
    const storage = memoryStorage();
    markOnboardingOffered("owner-b", storage);
    expect(wasOnboardingOffered("owner-b", storage)).toBe(true);
  });

  it("keeps one owner's record out of another's", () => {
    const storage = memoryStorage();
    markOnboardingOffered("owner-c", storage);
    expect(wasOnboardingOffered("owner-d", storage)).toBe(false);
  });

  it("still prevents the loop when storage throws", () => {
    const storage = throwingStorage();
    // A reader whose browser blocks storage must not be bounced repeatedly, so
    // the in-memory record has to stand in.
    expect(wasOnboardingOffered("owner-e", storage)).toBe(false);
    markOnboardingOffered("owner-e", storage);
    expect(wasOnboardingOffered("owner-e", storage)).toBe(true);
  });
});
