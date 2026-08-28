import { z } from "zod";

export const ITEM_PAGE_SIZE = 25;
const MAX_ITEM_PAGE_SIZE = 100;

export const itemDestinationSchema = z
  .object({
    feedId: z.uuid().optional(),
    categoryId: z.uuid().optional(),
  })
  .refine(({ feedId, categoryId }) => !(feedId && categoryId), {
    message: "Choose a feed or category, not both",
  });

export const itemPageInputSchema = z
  .object({
    cursor: z.string().min(1).nullish(),
    feedId: z.uuid().optional(),
    categoryId: z.uuid().optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_ITEM_PAGE_SIZE)
      .default(ITEM_PAGE_SIZE),
    direction: z.literal("forward").optional(),
  })
  .strict()
  .refine(({ feedId, categoryId }) => !(feedId && categoryId), {
    message: "Choose a feed or category, not both",
  });

export const itemDetailInputSchema = z
  .object({
    itemId: z.uuid(),
  })
  .strict();

export const itemNavigationInputSchema = z
  .object({
    itemId: z.uuid(),
    feedId: z.uuid().optional(),
    categoryId: z.uuid().optional(),
  })
  .strict()
  .refine(({ feedId, categoryId }) => !(feedId && categoryId), {
    message: "Choose a feed or category, not both",
  });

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
});

export type ItemPageInput = z.infer<typeof itemPageInputSchema>;
export type ItemPageCursor = z.infer<typeof itemPageCursorSchema>;
export type ItemNavigationInput = z.infer<typeof itemNavigationInputSchema>;
export type ItemDestination = Pick<ItemPageInput, "feedId" | "categoryId">;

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
