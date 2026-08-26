import { describe, expect, it } from "vitest";
import {
  decodeItemCursor,
  encodeItemCursor,
  itemPageInputSchema,
} from "./item-pagination";

const cursor = {
  hasPublishedAt: true,
  publishedAt: "2026-08-26T12:00:00.000Z",
  receivedAt: "2026-08-26T12:01:00.000Z",
  id: "00000000-0000-4000-8000-000000000001",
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
});
