import {
  categoryRepository,
  feedRepository,
  normalizeImportedCategoryName,
} from "@feedline-monorepo/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { type OpmlImportEntry, runOpmlImport } from "./opml-import";
import { createSubscriptionService } from "./subscriptions";

/**
 * The browser sends one chunk at a time so it can show real progress and no
 * single request has to outlive a slow feed. Eight is comfortably above the
 * import pool width and still finishes well inside a request timeout.
 */
export const IMPORT_CHUNK_MAX_ENTRIES = 8;

export const bulkSubscribeEntrySchema = z.object({
  feedUrl: z.string().min(1).max(2048),
  categoryName: z.string().max(200).nullable(),
});

export const bulkSubscribeInputSchema = z.object({
  entries: z
    .array(bulkSubscribeEntrySchema)
    .min(1)
    .max(IMPORT_CHUNK_MAX_ENTRIES),
});

export type BulkSubscribeInput = z.infer<typeof bulkSubscribeInputSchema>;

type BulkSubscribeGateway = Parameters<
  typeof createSubscriptionService
>[0]["gateway"];

/**
 * Files a chunk of feeds under named categories and reports one outcome per
 * entry. OPML import and onboarding both land here: the work is identical once
 * a source has been reduced to feed URLs and category names, and one
 * implementation is what keeps their duplicate handling and error vocabulary
 * from drifting apart.
 */
export async function runBulkSubscribe({
  ownerId,
  gateway,
  entries: requested,
}: {
  ownerId: string;
  gateway: BulkSubscribeGateway | undefined;
  entries: BulkSubscribeInput["entries"];
}) {
  if (!gateway) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Feed fetching is not configured",
    });
  }

  // Normalize once, so the name sent to the resolver and the key read back
  // from it are always the same string.
  const normalized = requested.map((entry) => ({
    feedUrl: entry.feedUrl,
    category: normalizeImportedCategoryName(entry.categoryName ?? ""),
  }));
  const names = new Map(
    normalized.flatMap((entry) =>
      entry.category
        ? [[entry.category.normalizedName, entry.category.name] as const]
        : [],
    ),
  );
  const categoryIdsByName =
    names.size > 0
      ? (
          await categoryRepository.resolveCategoriesByName({
            ownerId,
            names: [...names.values()],
          })
        ).categoryIdsByName
      : {};

  const service = createSubscriptionService({
    gateway,
    repository: feedRepository,
  });

  const entries: OpmlImportEntry[] = normalized.map((entry) => ({
    feedUrl: entry.feedUrl,
    categoryId: entry.category
      ? (categoryIdsByName[entry.category.normalizedName] ?? null)
      : null,
  }));

  return {
    outcomes: await runOpmlImport({
      entries,
      subscribe: (entry) =>
        service.subscribe({
          ownerId,
          url: entry.feedUrl,
          categoryId: entry.categoryId,
        }),
    }),
  };
}
