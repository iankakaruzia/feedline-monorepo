import { describe, expect, it } from "vitest";
import {
  decodeItemCursor,
  encodeItemCursor,
  itemNavigationInputSchema,
  itemPageInputSchema,
  markAllAsReadInputSchema,
} from "./item-pagination";

const cursor = {
  hasPublishedAt: true,
  publishedAt: "2026-08-26T12:00:00.000Z",
  receivedAt: "2026-08-26T12:01:00.000Z",
  id: "00000000-0000-4000-8000-000000000001",
  feedId: null,
  categoryId: null,
  uncategorized: false,
};

describe("item pagination", () => {
  it("round trips a dated cursor without exposing its object shape", () => {
    const encoded = encodeItemCursor(cursor);

    expect(encoded).not.toContain("publishedAt");
    expect(decodeItemCursor(encoded)).toEqual(cursor);
  });

  it("round trips an undated cursor", () => {
    const undated = {
      ...cursor,
      hasPublishedAt: false,
      publishedAt: null,
    };

    expect(decodeItemCursor(encodeItemCursor(undated))).toEqual(undated);
  });

  it("rejects malformed cursors and out-of-range limits", () => {
    expect(() => decodeItemCursor("not-a-cursor")).toThrow(
      "Invalid item cursor",
    );
    expect(itemPageInputSchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(itemPageInputSchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(
      itemPageInputSchema.safeParse({ direction: "backward" }).success,
    ).toBe(false);
  });

  it("accepts one destination filter and rejects ambiguous filters", () => {
    expect(
      itemPageInputSchema.parse({
        feedId: "00000000-0000-4000-8000-000000000002",
      }),
    ).toMatchObject({
      feedId: "00000000-0000-4000-8000-000000000002",
    });
    expect(
      itemPageInputSchema.safeParse({
        feedId: "00000000-0000-4000-8000-000000000002",
        categoryId: "00000000-0000-4000-8000-000000000003",
      }).success,
    ).toBe(false);
  });

  it("accepts uncategorized as a destination of its own", () => {
    expect(itemPageInputSchema.parse({ uncategorized: true })).toMatchObject({
      uncategorized: true,
    });
    expect(
      markAllAsReadInputSchema.parse({ uncategorized: true }),
    ).toMatchObject({ uncategorized: true });
    // Only the true form means anything: "uncategorized=false" would be a
    // second spelling of All Items.
    expect(
      itemPageInputSchema.safeParse({ uncategorized: false }).success,
    ).toBe(false);
  });

  it("rejects uncategorized paired with either other destination", () => {
    expect(
      itemPageInputSchema.safeParse({
        uncategorized: true,
        feedId: "00000000-0000-4000-8000-000000000002",
      }).success,
    ).toBe(false);
    expect(
      itemPageInputSchema.safeParse({
        uncategorized: true,
        categoryId: "00000000-0000-4000-8000-000000000003",
      }).success,
    ).toBe(false);
    expect(
      itemNavigationInputSchema.safeParse({
        itemId: "00000000-0000-4000-8000-000000000001",
        uncategorized: true,
        categoryId: "00000000-0000-4000-8000-000000000003",
      }).success,
    ).toBe(false);
  });

  it("validates the item navigation scope", () => {
    expect(
      itemNavigationInputSchema.parse({
        itemId: "00000000-0000-4000-8000-000000000001",
        feedId: "00000000-0000-4000-8000-000000000002",
      }),
    ).toMatchObject({
      itemId: "00000000-0000-4000-8000-000000000001",
      feedId: "00000000-0000-4000-8000-000000000002",
    });
    expect(
      itemNavigationInputSchema.safeParse({
        itemId: "00000000-0000-4000-8000-000000000001",
        feedId: "00000000-0000-4000-8000-000000000002",
        categoryId: "00000000-0000-4000-8000-000000000003",
      }).success,
    ).toBe(false);
  });

  it("round trips the destination encoded into a cursor", () => {
    const scopedCursor = {
      ...cursor,
      feedId: "00000000-0000-4000-8000-000000000002",
    };

    expect(decodeItemCursor(encodeItemCursor(scopedCursor))).toEqual(
      scopedCursor,
    );
  });

  it("round trips an uncategorized cursor", () => {
    const scopedCursor = { ...cursor, uncategorized: true };

    expect(decodeItemCursor(encodeItemCursor(scopedCursor))).toEqual(
      scopedCursor,
    );
  });

  it("accepts a legacy all-items cursor without destination fields", () => {
    const legacyCursor = Buffer.from(
      JSON.stringify({
        hasPublishedAt: true,
        publishedAt: "2026-08-26T12:00:00.000Z",
        receivedAt: "2026-08-26T12:01:00.000Z",
        id: "00000000-0000-4000-8000-000000000001",
      }),
      "utf8",
    ).toString("base64url");

    expect(decodeItemCursor(legacyCursor)).toMatchObject({
      feedId: null,
      categoryId: null,
      uncategorized: false,
    });
  });
});
