import { createHash } from "node:crypto";

import { z } from "zod";

import { ITEM_PAGE_SIZE } from "./item-pagination";
import { MAX_SEARCH_QUERY_LENGTH } from "./item-search";

const MAX_SAVED_PAGE_SIZE = 100;

/**
 * How the saved list is ordered. Both orders are by date, so both page by keyset
 * and neither needs the bounded window that relevance ranking forces on `/search`.
 */
export type SavedSort = "saved" | "published";

export const savedItemsInputSchema = z
  .object({
    cursor: z.string().min(1).nullish(),
    query: z.string().trim().max(MAX_SEARCH_QUERY_LENGTH).optional(),
    sort: z.enum(["saved", "published"]).default("saved"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_SAVED_PAGE_SIZE)
      .default(ITEM_PAGE_SIZE),
    // Sent by TanStack Query's infinite queries; the saved list only pages forward.
    direction: z.literal("forward").optional(),
  })
  .strict();

/**
 * `savedAt` restores a removed bookmark to the position it held, so undo returns a
 * row to where the reader last saw it rather than to the top of the list.
 */
export const setBookmarkInputSchema = z
  .object({
    itemId: z.uuid(),
    bookmarked: z.boolean(),
    savedAt: z.iso.datetime().optional(),
  })
  .strict()
  .refine(({ bookmarked, savedAt }) => bookmarked || savedAt === undefined, {
    message: "A saved time only applies when saving an item",
  });

const savedCursorSchema = z
  .object({
    /** Orders the `saved` sort. */
    savedAt: z.iso.datetime(),
    /** Orders the `published` sort: the item's publication or arrival instant. */
    sortedAt: z.iso.datetime(),
    itemId: z.uuid(),
    fingerprint: z.string().min(1),
  })
  .strict();

export type SavedItemsInput = z.infer<typeof savedItemsInputSchema>;
export type SetBookmarkInput = z.infer<typeof setBookmarkInputSchema>;
export type SavedCursor = z.infer<typeof savedCursorSchema>;

/**
 * Identifies the list a cursor belongs to, so a page boundary taken under one sort
 * or search term can never be replayed against another. Without this a reader who
 * changed the sort mid-list would silently receive a page from the wrong sequence.
 */
export function fingerprintSavedScope(scope: {
  sort: SavedSort;
  query?: string;
}) {
  const canonical = JSON.stringify([
    scope.sort,
    scope.query?.trim().toLowerCase() || null,
  ]);
  return createHash("sha256")
    .update(canonical)
    .digest("base64url")
    .slice(0, 22);
}

export function encodeSavedCursor(cursor: SavedCursor) {
  return Buffer.from(JSON.stringify(cursor), "utf8")
    .toString("base64url")
    .replace(/=+$/u, "");
}

export function decodeSavedCursor(
  value: string,
  expectedFingerprint: string,
): SavedCursor {
  let cursor: SavedCursor;
  try {
    const decoded = Buffer.from(value, "base64url").toString("utf8");
    cursor = savedCursorSchema.parse(JSON.parse(decoded) as unknown);
  } catch {
    throw new Error("Invalid saved cursor");
  }

  if (cursor.fingerprint !== expectedFingerprint) {
    throw new Error("Invalid saved cursor");
  }
  return cursor;
}

/**
 * The instant a restored bookmark is filed under. A client may hand back the time a
 * removal reported so undo restores the row's place in the list; a time in the future
 * would let it outrank every real save, so it is clamped to now.
 */
export function resolveSavedAt(savedAt: string | undefined, now: Date) {
  if (!savedAt) return now;
  const parsed = new Date(savedAt);
  if (Number.isNaN(parsed.getTime()) || parsed > now) return now;
  return parsed;
}
