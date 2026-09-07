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
import { registeredProcedure, router } from "../index";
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
