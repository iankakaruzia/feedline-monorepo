import { describe, expect, it } from "vitest";

import {
  decodeSavedCursor,
  encodeSavedCursor,
  fingerprintSavedScope,
  resolveSavedAt,
  savedItemsInputSchema,
  setBookmarkInputSchema,
} from "./bookmark-pagination";

const itemId = "00000000-0000-4000-8000-000000000001";

function cursor(overrides: Partial<Parameters<typeof encodeSavedCursor>[0]>) {
  return {
    savedAt: "2026-09-01T10:00:00.000Z",
    sortedAt: "2026-08-30T08:00:00.000Z",
    itemId,
    fingerprint: fingerprintSavedScope({ sort: "saved" }),
    ...overrides,
  };
}

describe("saved list input", () => {
  it("defaults to the newest saves first, one screen at a time", () => {
    expect(savedItemsInputSchema.parse({})).toEqual({
      sort: "saved",
      limit: 25,
    });
  });

  it("rejects a page larger than the list will serve", () => {
    expect(savedItemsInputSchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it("rejects a sort it does not offer", () => {
    expect(savedItemsInputSchema.safeParse({ sort: "relevance" }).success).toBe(
      false,
    );
  });

  it("rejects unknown fields rather than silently ignoring them", () => {
    expect(savedItemsInputSchema.safeParse({ feedId: itemId }).success).toBe(
      false,
    );
  });
});

describe("set bookmark input", () => {
  it("accepts a saved time when restoring an item", () => {
    expect(
      setBookmarkInputSchema.safeParse({
        itemId,
        bookmarked: true,
        savedAt: "2026-09-01T10:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("refuses a saved time on a removal, where it would mean nothing", () => {
    expect(
      setBookmarkInputSchema.safeParse({
        itemId,
        bookmarked: false,
        savedAt: "2026-09-01T10:00:00.000Z",
      }).success,
    ).toBe(false);
  });
});

describe("saved cursors", () => {
  it("round-trips a page boundary", () => {
    const value = cursor({});
    expect(
      decodeSavedCursor(encodeSavedCursor(value), value.fingerprint),
    ).toEqual(value);
  });

  it("refuses a cursor taken under a different sort", () => {
    const value = cursor({});
    expect(() =>
      decodeSavedCursor(
        encodeSavedCursor(value),
        fingerprintSavedScope({ sort: "published" }),
      ),
    ).toThrow("Invalid saved cursor");
  });

  it("refuses a cursor taken under a different search term", () => {
    const value = cursor({
      fingerprint: fingerprintSavedScope({ sort: "saved", query: "postgres" }),
    });
    expect(() =>
      decodeSavedCursor(
        encodeSavedCursor(value),
        fingerprintSavedScope({ sort: "saved", query: "sqlite" }),
      ),
    ).toThrow("Invalid saved cursor");
  });

  it("treats a search term as the same scope regardless of case or padding", () => {
    expect(fingerprintSavedScope({ sort: "saved", query: "  PostGres " })).toBe(
      fingerprintSavedScope({ sort: "saved", query: "postgres" }),
    );
  });

  it("treats an empty search term as no search term", () => {
    expect(fingerprintSavedScope({ sort: "saved", query: "   " })).toBe(
      fingerprintSavedScope({ sort: "saved" }),
    );
  });

  it.each(["not-base64url!", "", "eyJhIjoxfQ"])(
    "refuses the malformed cursor %s",
    (value) => {
      expect(() =>
        decodeSavedCursor(value, fingerprintSavedScope({ sort: "saved" })),
      ).toThrow("Invalid saved cursor");
    },
  );
});

describe("restoring a save time", () => {
  const now = new Date("2026-09-07T12:00:00.000Z");

  it("files a new save under the current instant", () => {
    expect(resolveSavedAt(undefined, now)).toEqual(now);
  });

  it("returns an undone removal to the place it held", () => {
    expect(resolveSavedAt("2026-09-01T10:00:00.000Z", now)).toEqual(
      new Date("2026-09-01T10:00:00.000Z"),
    );
  });

  it.each(["2027-01-01T00:00:00.000Z", "not a date"])(
    "clamps %s to now rather than letting it outrank every real save",
    (value) => {
      expect(resolveSavedAt(value, now)).toEqual(now);
    },
  );
});
