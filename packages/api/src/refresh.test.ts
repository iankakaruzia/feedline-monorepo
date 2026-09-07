import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  REFRESH_CHUNK_MAX_FEEDS,
  refreshInputSchema,
  refreshStatusInputSchema,
} from "./refresh";

const feedIds = (count: number) =>
  Array.from({ length: count }, () => randomUUID());

describe("refresh input", () => {
  it("accepts a chunk up to the server maximum", () => {
    expect(
      refreshInputSchema.safeParse({
        feedIds: feedIds(REFRESH_CHUNK_MAX_FEEDS),
      }).success,
    ).toBe(true);
  });

  it("rejects a chunk larger than the fetch gateway can serve", () => {
    expect(
      refreshInputSchema.safeParse({
        feedIds: feedIds(REFRESH_CHUNK_MAX_FEEDS + 1),
      }).success,
    ).toBe(false);
  });

  it("rejects an empty request rather than running an empty job", () => {
    expect(refreshInputSchema.safeParse({ feedIds: [] }).success).toBe(false);
  });

  it("rejects a duplicated feed so one chunk cannot ask twice", () => {
    const [id] = feedIds(1);
    expect(refreshInputSchema.safeParse({ feedIds: [id, id] }).success).toBe(
      false,
    );
  });
});

describe("refresh status input", () => {
  it("defaults to every feed the reader follows", () => {
    expect(refreshStatusInputSchema.parse({})).toEqual({});
    expect(refreshStatusInputSchema.parse(undefined)).toEqual({});
  });

  it("takes a marker to count arrivals against", () => {
    const since = "2026-09-07T12:00:00.000Z";
    expect(refreshStatusInputSchema.parse({ since })).toEqual({ since });
  });

  it("refuses a feed and a category at once, as the item list does", () => {
    expect(
      refreshStatusInputSchema.safeParse({
        feedId: randomUUID(),
        categoryId: randomUUID(),
      }).success,
    ).toBe(false);
  });
});
