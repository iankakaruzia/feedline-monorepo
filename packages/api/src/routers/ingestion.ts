import { feedRepository, refreshRepository } from "@feedline-monorepo/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../index";
import { createSubscriptionService, SubscriptionError } from "../subscriptions";

export const ingestionRouter = router({
  health: protectedProcedure.query(({ ctx }) =>
    refreshRepository.healthSummary(ctx.ownerId),
  ),
  subscriptions: protectedProcedure.query(({ ctx }) =>
    feedRepository.listSubscriptions(ctx.ownerId),
  ),
  subscribe: protectedProcedure
    .input(z.object({ url: z.string() }))
    .mutation(async ({ ctx, input }) => {
      if (!ctx.feedFetchGateway) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Feed fetching is not configured",
        });
      }
      try {
        return await createSubscriptionService({
          gateway: ctx.feedFetchGateway,
          repository: feedRepository,
        }).subscribe({ ownerId: ctx.ownerId, url: input.url });
      } catch (error) {
        if (error instanceof SubscriptionError) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: error.message,
            cause: error,
          });
        }
        throw error;
      }
    }),
});
