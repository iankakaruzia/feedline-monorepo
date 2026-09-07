import { bulkSubscribeInputSchema, runBulkSubscribe } from "../bulk-subscribe";
import { registeredProcedure, router } from "../index";

export const onboardingRouter = router({
  /**
   * Starter-pack feeds take the same validated path a hand-typed URL does, so a
   * dead or slow curated feed is reported rather than silently seeded. The
   * browser chunks the selection to keep the progress bar honest.
   */
  addFeeds: registeredProcedure
    .input(bulkSubscribeInputSchema)
    .mutation(({ ctx, input }) =>
      runBulkSubscribe({
        ownerId: ctx.ownerId,
        gateway: ctx.feedFetchGateway,
        entries: input.entries,
      }),
    ),
});
