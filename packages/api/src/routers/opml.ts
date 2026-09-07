import { feedRepository } from "@feedline-monorepo/db";
import {
  FeedParserError,
  OPML_MAX_BYTES,
  OPML_MAX_ENTRIES,
  parseOpml,
} from "@feedline-monorepo/feed-ingestion";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { bulkSubscribeInputSchema, runBulkSubscribe } from "../bulk-subscribe";
import { protectedProcedure, registeredProcedure, router } from "../index";
import { buildOpmlExport } from "../opml-export";
import { classifyOpmlEntries } from "../opml-import";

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

  // protectedProcedure, not registeredProcedure: exporting reads the
  // subscriptions the caller already owns and writes nothing, so a guest may
  // take the curated collection with them.
  export: protectedProcedure.query(async ({ ctx }) => {
    const rows = await feedRepository.listSubscriptionsForExport(ctx.ownerId);
    return buildOpmlExport({ rows, now: new Date() });
  }),

  importChunk: registeredProcedure
    .input(bulkSubscribeInputSchema)
    .mutation(({ ctx, input }) =>
      runBulkSubscribe({
        ownerId: ctx.ownerId,
        gateway: ctx.feedFetchGateway,
        entries: input.entries,
      }),
    ),
});
