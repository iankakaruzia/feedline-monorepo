import { describe, expect, it } from "vitest";

import { findMatchingItem } from "./feed-repository";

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
      }),
    ).toMatchObject({ id: "url-match" });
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
        },
      ),
    ).toBeNull();
  });
});
