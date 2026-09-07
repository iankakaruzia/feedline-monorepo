import { z } from "zod";

/**
 * Feeds one request may refresh. The fetch gateway refuses rather than queues
 * when its slots are full, so a chunk much larger than its own concurrency
 * mostly returns "busy". The same reasoning caps OPML import at eight.
 */
export const REFRESH_CHUNK_MAX_FEEDS = 8;

export const refreshInputSchema = z
  .object({
    feedIds: z
      .array(z.uuid())
      .min(1)
      .max(REFRESH_CHUNK_MAX_FEEDS)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "Ask for each feed once",
      }),
  })
  .strict();

export const refreshStatusInputSchema = z
  .object({
    feedId: z.uuid().optional(),
    categoryId: z.uuid().optional(),
    /** When the reader's current list was loaded; arrivals are counted after it. */
    since: z.iso.datetime().optional(),
  })
  .strict()
  .refine(({ feedId, categoryId }) => !(feedId && categoryId), {
    message: "Choose a feed or category, not both",
  })
  // Asking about everything is the common case, so it needs no input at all.
  .default({});

export type RefreshInput = z.infer<typeof refreshInputSchema>;
export type RefreshStatusInput = z.infer<typeof refreshStatusInputSchema>;

/**
 * What one feed did, in the vocabulary a reader is shown.
 *
 * `unchanged` covers a 304 and a fetch that parsed but added nothing — both
 * mean "nothing new to read". `in_progress` is the coalescing answer: another
 * run holds the lease. `busy` is the fetch gateway turning us away, which is
 * not the same as the feed being broken and must not read like it.
 */
export type RefreshFeedOutcome =
  | { feedId: string; outcome: "updated"; newItemCount: number }
  | { feedId: string; outcome: "unchanged" }
  | { feedId: string; outcome: "in_progress" }
  | { feedId: string; outcome: "busy" }
  | {
      feedId: string;
      outcome: "failed";
      errorCategory: string;
      permanent: boolean;
    };

export type RefreshResult = { results: RefreshFeedOutcome[] };
