import { z } from "zod";

export const ITEM_PAGE_SIZE = 25;
const MAX_ITEM_PAGE_SIZE = 100;

/**
 * Where a reader is reading. Absent means All Items; otherwise exactly one of the
 * three is set.
 *
 * `uncategorized` is only ever `true` because a false one would be a second
 * spelling of All Items, and two ways to say the same thing is how a cursor
 * fingerprint stops matching itself.
 */
export const destinationFields = {
  feedId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  uncategorized: z.literal(true).optional(),
};

export const AMBIGUOUS_DESTINATION_MESSAGE =
  "Choose a feed, a category, or uncategorized";

/**
 * Shared so the rule is stated once. It is applied to four schemas, and a
 * destination the item list accepts but `refreshStatus` rejects is a bug that
 * only shows up on one surface.
 */
export function hasAtMostOneDestination({
  feedId,
  categoryId,
  uncategorized,
}: {
  feedId?: string;
  categoryId?: string;
  uncategorized?: true;
}) {
  return [feedId, categoryId, uncategorized].filter(Boolean).length <= 1;
}

export const itemDestinationSchema = z
  .object(destinationFields)
  .refine(hasAtMostOneDestination, { message: AMBIGUOUS_DESTINATION_MESSAGE });

export const itemPageInputSchema = z
  .object({
    cursor: z.string().min(1).nullish(),
    ...destinationFields,
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_ITEM_PAGE_SIZE)
      .default(ITEM_PAGE_SIZE),
    direction: z.literal("forward").optional(),
  })
  .strict()
  .refine(hasAtMostOneDestination, { message: AMBIGUOUS_DESTINATION_MESSAGE });

export const itemDetailInputSchema = z
  .object({
    itemId: z.uuid(),
  })
  .strict();

export const itemNavigationInputSchema = z
  .object({
    itemId: z.uuid(),
    ...destinationFields,
  })
  .strict()
  .refine(hasAtMostOneDestination, { message: AMBIGUOUS_DESTINATION_MESSAGE });

export const setItemReadStateInputSchema = z
  .object({
    itemId: z.uuid(),
    isRead: z.boolean(),
  })
  .strict();

export const markAllAsReadInputSchema = itemDestinationSchema;

export const undoReadStateInputSchema = z
  .object({
    operationId: z.uuid(),
  })
  .strict();

export const itemPageCursorSchema = z.object({
  hasPublishedAt: z.boolean(),
  publishedAt: z.iso.datetime().nullable(),
  receivedAt: z.iso.datetime(),
  id: z.uuid(),
  feedId: z.uuid().nullable().default(null),
  categoryId: z.uuid().nullable().default(null),
  uncategorized: z.boolean().default(false),
});

export type ItemPageInput = z.infer<typeof itemPageInputSchema>;
export type ItemPageCursor = z.infer<typeof itemPageCursorSchema>;
export type ItemNavigationInput = z.infer<typeof itemNavigationInputSchema>;
export type ItemDestination = Pick<
  ItemPageInput,
  "feedId" | "categoryId" | "uncategorized"
>;

export function encodeItemCursor(value: ItemPageCursor) {
  const payload = JSON.stringify(value);
  return Buffer.from(payload, "utf8").toString("base64url").replace(/=+$/u, "");
}

export function decodeItemCursor(value: string): ItemPageCursor {
  try {
    const decoded = Buffer.from(value, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(decoded);
    return itemPageCursorSchema.parse(parsed);
  } catch {
    throw new Error("Invalid item cursor");
  }
}
