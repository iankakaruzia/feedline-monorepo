import {
  categoryRepository,
  feedRepository,
  normalizeImportedCategoryName,
} from "@feedline-monorepo/db";
import {
  FeedParserError,
  OPML_MAX_BYTES,
  OPML_MAX_ENTRIES,
  parseOpml,
} from "@feedline-monorepo/feed-ingestion";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { registeredProcedure, router } from "../index";
import {
  classifyOpmlEntries,
  type OpmlImportEntry,
  runOpmlImport,
} from "../opml-import";
import { createSubscriptionService } from "../subscriptions";

/**
 * The browser sends one chunk at a time so it can show real progress and no
 * single request has to outlive a slow feed. Eight is comfortably above the
 * import pool width and still finishes well inside a request timeout.
 */
const IMPORT_CHUNK_MAX_ENTRIES = 8;

const importEntrySchema = z.object({
  feedUrl: z.string().min(1).max(2048),
  categoryName: z.string().max(200).nullable(),
});

const parserMessages: Record<string, string> = {
  empty_input: "That file is empty.",
  malformed_xml: "That file is not valid XML.",
  unsupported_format: "That file is not an OPML subscription list.",
  missing_feed_structure: "That OPML file has no subscription list.",
  too_many_entries: `That file lists more than ${OPML_MAX_ENTRIES} feeds. Split it and import the parts separately.`,
};

export const opmlRouter = router({
  preview: registeredProcedure
    .input(z.object({ content: z.string().min(1).max(OPML_MAX_BYTES) }))
    .mutation(async ({ ctx, input }) => {
      let parsed: ReturnType<typeof parseOpml>;
      try {
        parsed = parseOpml(input.content);
      } catch (error) {
        if (error instanceof FeedParserError) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              parserMessages[error.code] ?? "That OPML file could not be read.",
            cause: error,
          });
        }
        throw error;
      }

      const subscribedCanonicalUrls =
        await feedRepository.findSubscribedCanonicalUrls({
          ownerId: ctx.ownerId,
          canonicalUrls: [
            ...new Set(parsed.entries.map((entry) => entry.canonicalUrl)),
          ],
        });

      return classifyOpmlEntries({
        entries: parsed.entries,
        invalidUrlCount: parsed.invalidUrlCount,
        subscribedCanonicalUrls,
      });
    }),

  importChunk: registeredProcedure
    .input(
      z.object({
        entries: z
          .array(importEntrySchema)
          .min(1)
          .max(IMPORT_CHUNK_MAX_ENTRIES),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (!ctx.feedFetchGateway) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Feed fetching is not configured",
        });
      }

      // Normalize once, so the name sent to the resolver and the key read back
      // from it are always the same string.
      const normalized = input.entries.map((entry) => ({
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
                ownerId: ctx.ownerId,
                names: [...names.values()],
              })
            ).categoryIdsByName
          : {};

      const service = createSubscriptionService({
        gateway: ctx.feedFetchGateway,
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
              ownerId: ctx.ownerId,
              url: entry.feedUrl,
              categoryId: entry.categoryId,
            }),
        }),
      };
    }),
});
