import { describe, expect, it } from "vitest";

import { compareItemOrder, findMatchingItem } from "./feed-repository";
import { itemDetailInputSchema } from "./item-pagination";

const item = (overrides: Record<string, unknown> = {}) => ({
  id: "existing-id",
  feedId: "feed-id",
  identityKind: "guid" as const,
  identityValue: "stable-guid",
  title: "Existing title",
  summary: null,
  contentHtml: null,
  author: null,
  itemUrl: "https://example.test/article",
  publishedAt: null,
  receivedAt: new Date(),
  searchDocument: "",
  ...overrides,
});

describe("findMatchingItem", () => {
  it("prefers exact identity over URL and fingerprint aliases", () => {
    const existing = [
      item({
        id: "url-match",
        identityKind: "url",
        identityValue: "https://example.test/article",
      }),
      item({
        id: "fingerprint-match",
        identityKind: "fingerprint",
        identityValue: "fingerprint-1",
      }),
      item({ id: "exact-match", identityValue: "guid-1" }),
    ];

    expect(
      findMatchingItem(existing, {
        feedId: "feed-id",
        identityKind: "guid",
        identityValue: "guid-1",
        itemUrl: "https://example.test/article",
        fingerprint: "fingerprint-1",
        legacyFingerprint: null,
      }),
    ).toMatchObject({ id: "exact-match" });
  });

  it("matches canonical item URLs before fingerprints", () => {
    const existing = [
      item({ id: "fingerprint-match", itemUrl: null }),
      item({
        id: "url-match",
        itemUrl: "https://example.test/article",
      }),
    ];

    expect(
      findMatchingItem(existing, {
        feedId: "feed-id",
        identityKind: "fingerprint",
        identityValue: "fingerprint-1",
        itemUrl: "HTTPS://EXAMPLE.TEST:443/article#comments",
        fingerprint: "fingerprint-1",
        legacyFingerprint: null,
      }),
    ).toMatchObject({ id: "url-match" });
  });

  it("matches legacy fingerprints when the current fingerprint misses", () => {
    const existing = [
      item({
        id: "legacy-match",
        identityKind: "fingerprint",
        identityValue: "legacy-fingerprint",
        itemUrl: null,
      }),
    ];

    expect(
      findMatchingItem(existing, {
        feedId: "feed-id",
        identityKind: "guid",
        identityValue: "new-guid",
        itemUrl: null,
        fingerprint: "current-fingerprint",
        legacyFingerprint: "legacy-fingerprint",
      }),
    ).toMatchObject({ id: "legacy-match", matchReason: "legacy-fingerprint" });
  });

  it("only matches aliases within the same feed", () => {
    expect(
      findMatchingItem(
        [
          item({
            feedId: "other-feed",
            itemUrl: "https://example.test/article",
          }),
        ],
        {
          feedId: "feed-id",
          identityKind: "fingerprint",
          identityValue: "fingerprint-1",
          itemUrl: "https://example.test/article",
          fingerprint: "fingerprint-1",
          legacyFingerprint: null,
        },
      ),
    ).toBeNull();
  });
});

describe("compareItemOrder", () => {
  it("puts dated items first and resolves every tie deterministically", () => {
    const later = item({
      id: "00000000-0000-4000-8000-000000000003",
      publishedAt: new Date("2026-08-26T12:00:00.000Z"),
      receivedAt: new Date("2026-08-26T12:01:00.000Z"),
    });
    const earlierId = item({
      id: "00000000-0000-4000-8000-000000000001",
      publishedAt: new Date("2026-08-26T12:00:00.000Z"),
      receivedAt: new Date("2026-08-26T12:01:00.000Z"),
    });
    const undated = item({
      id: "00000000-0000-4000-8000-000000000099",
      publishedAt: null,
      receivedAt: new Date("2026-08-27T12:00:00.000Z"),
    });

    expect(compareItemOrder(later, earlierId)).toBeLessThan(0);
    expect(compareItemOrder(earlierId, later)).toBeGreaterThan(0);
    expect(compareItemOrder(later, undated)).toBeLessThan(0);
  });
});

describe("itemDetailInputSchema", () => {
  it("accepts a valid UUID item ID", () => {
    expect(
      itemDetailInputSchema.parse({
        itemId: "00000000-0000-4000-8000-000000000001",
      }),
    ).toEqual({ itemId: "00000000-0000-4000-8000-000000000001" });
  });

  it("rejects unknown keys independently of UUID validation", () => {
    expect(() =>
      itemDetailInputSchema.parse({
        itemId: "00000000-0000-4000-8000-000000000001",
        extra: true,
      }),
    ).toThrow();
  });

  it("rejects malformed item IDs", () => {
    expect(() =>
      itemDetailInputSchema.parse({ itemId: "not-a-uuid" }),
    ).toThrow();
  });
});
