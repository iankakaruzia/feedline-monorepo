import { describe, expect, it } from "vitest";
import { createGuestConversionStore } from "./guest-conversion-state";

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

describe("guest conversion state", () => {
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
});
