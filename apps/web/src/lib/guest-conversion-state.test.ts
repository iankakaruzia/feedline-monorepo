import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGuestConversionStore,
  GUEST_PROMPT_DISMISS_FOCUS_SELECTORS,
  restoreFocusAfterGuestPromptDismiss,
  shouldShowGuestConversionPrompt,
} from "./guest-conversion-state";

class MapStorage {
  private readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

class ThrowingStorage {
  getItem(): string | null {
    throw new Error("storage unavailable");
  }

  setItem(): void {
    throw new Error("storage unavailable");
  }
}

class FlakyReadStorage {
  private readonly map = new Map<string, string>();
  private failReads = false;

  getItem(key: string): string | null {
    if (this.failReads) {
      throw new Error("storage unavailable");
    }
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  failSubsequentReads(): void {
    this.failReads = true;
  }
}

describe("guest conversion state", () => {
  describe("prompt visibility", () => {
    it("suppresses stored guest visibility for a registered session", () => {
      expect(
        shouldShowGuestConversionPrompt({
          isGuest: false,
          ownerId: "converted-user",
          visibleOwnerId: "converted-user",
        }),
      ).toBe(false);
    });

    it("suppresses stale visibility across guest owner transitions", () => {
      expect(
        shouldShowGuestConversionPrompt({
          isGuest: true,
          ownerId: "guest-b",
          visibleOwnerId: "guest-a",
        }),
      ).toBe(false);
      expect(
        shouldShowGuestConversionPrompt({
          isGuest: true,
          ownerId: "guest-b",
          visibleOwnerId: "guest-b",
        }),
      ).toBe(true);
    });
  });

  it("shows after the first qualifying milestone and stays dismissed", () => {
    const storage = new MapStorage();
    const store = createGuestConversionStore(storage);

    expect(store.shouldShow("guest-a")).toBe(false);
    store.record("guest-a", "layout-change");
    expect(store.shouldShow("guest-a")).toBe(true);
    store.dismiss("guest-a");
    store.record("guest-a", "article-read");

    expect(store.shouldShow("guest-a")).toBe(false);
    expect(store.shouldShow("guest-b")).toBe(false);
  });

  it("persists milestone and dismissal when storage throws", () => {
    const storage = new ThrowingStorage();
    const store = createGuestConversionStore(storage);

    expect(store.shouldShow("fallback-owner")).toBe(false);
    store.record("fallback-owner", "article-read");
    expect(store.shouldShow("fallback-owner")).toBe(true);
    store.dismiss("fallback-owner");
    expect(store.shouldShow("fallback-owner")).toBe(false);
  });

  it("ignores repeated milestones and keeps dismissal stable", () => {
    const storage = new ThrowingStorage();
    const store = createGuestConversionStore(storage);

    store.record("repeat-owner", "layout-change");
    store.record("repeat-owner", "layout-change");
    store.record("repeat-owner", "article-read");
    expect(store.shouldShow("repeat-owner")).toBe(true);

    store.dismiss("repeat-owner");
    store.record("repeat-owner", "article-read");
    store.record("repeat-owner", "layout-change");
    expect(store.shouldShow("repeat-owner")).toBe(false);
  });

  it("handles empty owner IDs without throwing", () => {
    const storage = new MapStorage();
    const store = createGuestConversionStore(storage);

    expect(() => {
      store.record("", "article-read");
      store.dismiss("");
    }).not.toThrow();
    expect(store.shouldShow("")).toBe(false);
  });

  it("scopes dismissal and milestones by owner during rotation", () => {
    const storage = new MapStorage();
    const store = createGuestConversionStore(storage);

    store.record("rotation-a", "article-read");
    store.dismiss("rotation-a");
    store.record("rotation-b", "layout-change");

    expect(store.shouldShow("rotation-a")).toBe(false);
    expect(store.shouldShow("rotation-b")).toBe(true);
  });

  it("keeps dismissal when storage reads fail after successful writes", () => {
    const storage = new FlakyReadStorage();
    const store = createGuestConversionStore(storage);

    store.record("flaky-owner", "layout-change");
    store.dismiss("flaky-owner");
    storage.failSubsequentReads();

    store.record("flaky-owner", "article-read");
    expect(store.shouldShow("flaky-owner")).toBe(false);
  });

  describe("default storage resolution", () => {
    let originalDescriptor: PropertyDescriptor | undefined;

    afterEach(() => {
      vi.unstubAllGlobals();
      if (originalDescriptor) {
        Object.defineProperty(globalThis, "sessionStorage", originalDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, "sessionStorage");
      }
      originalDescriptor = undefined;
    });

    it("uses in-memory fallback when sessionStorage access throws", () => {
      originalDescriptor = Object.getOwnPropertyDescriptor(
        globalThis,
        "sessionStorage",
      );
      Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        get() {
          throw new DOMException("Access denied", "SecurityError");
        },
      });

      const store = createGuestConversionStore();

      expect(() => store.record("secure-owner", "article-read")).not.toThrow();
      expect(store.shouldShow("secure-owner")).toBe(true);
    });
  });
});

describe("guest prompt dismissal focus", () => {
  function createRoot(present: Record<string, { isConnected: boolean }>) {
    const focused: string[] = [];
    return {
      focused,
      querySelector(selectors: string) {
        const candidate = present[selectors];
        if (!candidate) return null;
        return {
          isConnected: candidate.isConnected,
          focus: () => focused.push(selectors),
        };
      },
    };
  }

  it("prefers a persistent Create Account link", () => {
    const [createAccount, shellHeading] = GUEST_PROMPT_DISMISS_FOCUS_SELECTORS;
    const root = createRoot({
      [createAccount]: { isConnected: true },
      [shellHeading]: { isConnected: true },
    });

    expect(restoreFocusAfterGuestPromptDismiss(root)).toBe(createAccount);
    expect(root.focused).toEqual([createAccount]);
  });

  it("falls back to the shell heading when no Create Account link is rendered", () => {
    const [, shellHeading] = GUEST_PROMPT_DISMISS_FOCUS_SELECTORS;
    const root = createRoot({ [shellHeading]: { isConnected: true } });

    expect(restoreFocusAfterGuestPromptDismiss(root)).toBe(shellHeading);
    expect(root.focused).toEqual([shellHeading]);
  });

  it("skips detached candidates and focuses nothing when none remain", () => {
    const [createAccount, shellHeading] = GUEST_PROMPT_DISMISS_FOCUS_SELECTORS;
    const root = createRoot({
      [createAccount]: { isConnected: false },
      [shellHeading]: { isConnected: false },
    });

    expect(restoreFocusAfterGuestPromptDismiss(root)).toBeNull();
    expect(root.focused).toEqual([]);
  });
});
