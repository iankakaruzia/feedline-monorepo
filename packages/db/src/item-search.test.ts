import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  buildSearchTerms,
  decodeSearchCursor,
  encodeSearchCursor,
  fingerprintSearchScope,
  HIGHLIGHT_START,
  HIGHLIGHT_STOP,
  MAX_SEARCH_QUERY_LENGTH,
  resolveSearchRange,
  SEARCH_RESULT_WINDOW,
  searchItemsInputSchema,
} from "./item-search";

describe("buildSearchTerms", () => {
  it("treats the trailing token as a prefix so results arrive while typing", () => {
    expect(buildSearchTerms("postgres inde")).toEqual({
      committed: "postgres",
      prefix: "inde",
    });
  });

  it("treats a single word as a prefix with nothing committed", () => {
    expect(buildSearchTerms("postg")).toEqual({
      committed: "",
      prefix: "postg",
    });
  });

  it("commits every token once the reader types a trailing space", () => {
    expect(buildSearchTerms("postgres index ")).toEqual({
      committed: "postgres index",
      prefix: "",
    });
  });

  it("keeps a closed quoted phrase committed rather than prefixing it", () => {
    expect(buildSearchTerms('"full text search"')).toEqual({
      committed: '"full text search"',
      prefix: "",
    });
  });

  it("does not prefix a token inside an unterminated quote", () => {
    expect(buildSearchTerms('"full text sea')).toEqual({
      committed: '"full text sea',
      prefix: "",
    });
  });

  it("does not prefix a negated token, which would invert the meaning", () => {
    expect(buildSearchTerms("postgres -draf")).toEqual({
      committed: "postgres -draf",
      prefix: "",
    });
  });

  it("does not prefix a trailing operator word", () => {
    expect(buildSearchTerms("postgres or")).toEqual({
      committed: "postgres or",
      prefix: "",
    });
  });

  it("strips characters that are not valid inside a tsquery lexeme", () => {
    expect(buildSearchTerms("post(gres!")).toEqual({
      committed: "post(gres!",
      prefix: "",
    });
    expect(buildSearchTerms("re-index")).toEqual({
      committed: "",
      prefix: "re-index",
    });
  });

  it("yields nothing searchable for blank or punctuation-only input", () => {
    // Nothing here can become a lexeme, so the caller answers without a query.
    for (const raw of ["   ", "!!! ???", "...", "-", "'"]) {
      expect(buildSearchTerms(raw)).toEqual({ committed: "", prefix: "" });
    }
  });

  it("caps the query at the documented length", () => {
    const terms = buildSearchTerms("a".repeat(MAX_SEARCH_QUERY_LENGTH + 50));
    expect(terms.prefix).toHaveLength(MAX_SEARCH_QUERY_LENGTH);
  });
});

describe("highlight delimiters", () => {
  it("uses control characters that cannot appear in readable feed text", () => {
    expect(HIGHLIGHT_START).toBe("\u0002");
    expect(HIGHLIGHT_STOP).toBe("\u0003");
  });

  it("matches the pair the web app splits on", () => {
    // The web app cannot import this package without pulling the database driver
    // into its bundle, so the two copies are compared here instead.
    const webSource = readFileSync(
      new URL("../../../apps/web/src/lib/search-highlight.ts", import.meta.url),
      "utf8",
    );
    expect(webSource).toContain('export const HIGHLIGHT_START = "\\u0002";');
    expect(webSource).toContain('export const HIGHLIGHT_STOP = "\\u0003";');
  });
});

describe("search cursors", () => {
  const scope = { query: "postgres", sort: "relevance" as const };

  it("round-trips an offset for an unchanged scope", () => {
    const fingerprint = fingerprintSearchScope(scope);
    const cursor = encodeSearchCursor({ offset: 25, fingerprint });
    expect(decodeSearchCursor(cursor, fingerprint)).toEqual({
      offset: 25,
      fingerprint,
    });
  });

  it("rejects a cursor once the query changes", () => {
    const cursor = encodeSearchCursor({
      offset: 25,
      fingerprint: fingerprintSearchScope(scope),
    });
    expect(() =>
      decodeSearchCursor(
        cursor,
        fingerprintSearchScope({ ...scope, query: "sqlite" }),
      ),
    ).toThrow("Invalid search cursor");
  });

  it("rejects a cursor once a filter changes", () => {
    const cursor = encodeSearchCursor({
      offset: 25,
      fingerprint: fingerprintSearchScope(scope),
    });
    expect(() =>
      decodeSearchCursor(
        cursor,
        fingerprintSearchScope({
          ...scope,
          categoryId: "0f2a2f4c-2a52-4a9f-9c1f-3b6b0b5f7a11",
        }),
      ),
    ).toThrow("Invalid search cursor");
  });

  // Uncategorized and unscoped can hold the same rows for a reader who has filed
  // nothing, which is precisely when an offset replayed across them would look
  // like it worked.
  it("rejects a cursor once the scope narrows to uncategorized", () => {
    const cursor = encodeSearchCursor({
      offset: 25,
      fingerprint: fingerprintSearchScope(scope),
    });
    expect(() =>
      decodeSearchCursor(
        cursor,
        fingerprintSearchScope({ ...scope, uncategorized: true }),
      ),
    ).toThrow("Invalid search cursor");
  });

  it("rejects malformed and out-of-window cursors", () => {
    const fingerprint = fingerprintSearchScope(scope);
    expect(() => decodeSearchCursor("not-base64url!", fingerprint)).toThrow(
      "Invalid search cursor",
    );
    expect(() =>
      decodeSearchCursor(
        encodeSearchCursor({
          offset: SEARCH_RESULT_WINDOW + 1,
          fingerprint,
        }),
        fingerprint,
      ),
    ).toThrow("Invalid search cursor");
  });

  it("ignores query casing and surrounding space when fingerprinting", () => {
    expect(fingerprintSearchScope({ ...scope, query: "  POSTGRES  " })).toBe(
      fingerprintSearchScope(scope),
    );
  });
});

describe("resolveSearchRange", () => {
  it("returns no bounds when no dates are given", () => {
    expect(resolveSearchRange({})).toEqual({ from: null, toExclusive: null });
  });

  it("treats the end date as inclusive by advancing to the next day", () => {
    const range = resolveSearchRange({ from: "2026-01-10", to: "2026-01-12" });
    expect(range.from?.toISOString()).toBe("2026-01-10T00:00:00.000Z");
    expect(range.toExclusive?.toISOString()).toBe("2026-01-13T00:00:00.000Z");
  });

  it("supports an open-ended range in either direction", () => {
    expect(resolveSearchRange({ from: "2026-01-10" }).toExclusive).toBeNull();
    expect(resolveSearchRange({ to: "2026-01-10" }).from).toBeNull();
  });
});

describe("searchItemsInputSchema", () => {
  const feedId = "0f2a2f4c-2a52-4a9f-9c1f-3b6b0b5f7a11";
  const categoryId = "1f2a2f4c-2a52-4a9f-9c1f-3b6b0b5f7a22";

  it("defaults to relevance ordering and the standard page size", () => {
    const parsed = searchItemsInputSchema.parse({ query: "postgres" });
    expect(parsed.sort).toBe("relevance");
    expect(parsed.limit).toBe(25);
  });

  it("rejects a feed and a category together", () => {
    expect(() =>
      searchItemsInputSchema.parse({ query: "postgres", feedId, categoryId }),
    ).toThrow(/feed, a category, or uncategorized/i);
  });

  it("rejects an end date before the start date", () => {
    expect(() =>
      searchItemsInputSchema.parse({
        query: "postgres",
        from: "2026-02-01",
        to: "2026-01-01",
      }),
    ).toThrow(/on or after/i);
  });

  it("rejects an empty query and one past the length cap", () => {
    expect(() => searchItemsInputSchema.parse({ query: "   " })).toThrow();
    expect(() =>
      searchItemsInputSchema.parse({
        query: "a".repeat(MAX_SEARCH_QUERY_LENGTH + 1),
      }),
    ).toThrow();
  });

  it("accepts the paging direction TanStack Query sends with every request", () => {
    expect(
      searchItemsInputSchema.parse({ query: "postgres", direction: "forward" }),
    ).toMatchObject({ direction: "forward" });
  });

  it("rejects unknown keys", () => {
    expect(() =>
      searchItemsInputSchema.parse({ query: "postgres", ownerId: "spoofed" }),
    ).toThrow();
  });
});
