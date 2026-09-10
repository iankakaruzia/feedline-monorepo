import {
  bookmarkRepository,
  feedRepository,
  itemDetailInputSchema,
  itemNavigationInputSchema,
  itemPageInputSchema,
  markAllAsReadInputSchema,
  NavigationResourceNotFoundError,
  navigationRepository,
  refreshRepository,
  SubscriptionNotFoundError,
  savedItemsInputSchema,
  searchItemsInputSchema,
  setBookmarkInputSchema,
  setItemReadStateInputSchema,
  undoReadStateInputSchema,
} from "@feedline-monorepo/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, registeredProcedure, router } from "../index";
import {
  assignCategoryInputSchema,
  navigationResourceError,
} from "../navigation";
import { refreshInputSchema, refreshStatusInputSchema } from "../refresh";
import {
  createSubscriptionService,
  removeSubscriptionInputSchema,
  SubscriptionError,
  updateSubscriptionInputSchema,
} from "../subscriptions";

export const ingestionRouter = router({
  health: protectedProcedure.query(({ ctx }) =>
    refreshRepository.healthSummary(ctx.ownerId),
  ),
  subscriptions: protectedProcedure.query(({ ctx }) =>
    feedRepository.listSubscriptions(ctx.ownerId),
  ),
  items: protectedProcedure
    .input(itemPageInputSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await feedRepository.listItems(ctx.ownerId, input);
      } catch (error) {
        if (error instanceof Error && error.message === "Invalid item cursor") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "The feed list cursor is invalid. Load the list again.",
          });
        }
        throw error;
      }
    }),
  searchItems: protectedProcedure
    .input(searchItemsInputSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await feedRepository.searchItems(ctx.ownerId, input);
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Invalid search cursor"
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "The search cursor is invalid. Run the search again.",
          });
        }
        throw error;
      }
    }),
  item: protectedProcedure
    .input(itemDetailInputSchema)
    .query(async ({ ctx, input }) => {
      const item = await feedRepository.getItem(ctx.ownerId, input.itemId);
      if (!item) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Feed item was not found",
        });
      }
      return item;
    }),
  itemNavigation: protectedProcedure
    .input(itemNavigationInputSchema)
    .query(async ({ ctx, input }) => {
      const navigation = await feedRepository.getItemNavigation(
        ctx.ownerId,
        input,
      );
      if (!navigation) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Feed item was not found",
        });
      }
      return navigation;
    }),
  setItemReadState: protectedProcedure
    .input(setItemReadStateInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await feedRepository.setItemReadState({
          ownerId: ctx.ownerId,
          ...input,
        });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Feed item was not found"
        ) {
          throw new TRPCError({ code: "NOT_FOUND", message: error.message });
        }
        throw error;
      }
    }),
  markAllAsRead: protectedProcedure
    .input(markAllAsReadInputSchema)
    .mutation(({ ctx, input }) =>
      feedRepository.markAllAsRead({ ownerId: ctx.ownerId, ...input }),
    ),
  savedItems: protectedProcedure
    .input(savedItemsInputSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await bookmarkRepository.listSaved(ctx.ownerId, input);
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Invalid saved cursor"
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "The saved list cursor is invalid. Load the list again.",
          });
        }
        throw error;
      }
    }),
  // Guests may save, like they may mark as read: the rows are theirs, they are
  // carried over if the guest signs up, and they are purged with the guest if not.
  setBookmark: protectedProcedure
    .input(setBookmarkInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await bookmarkRepository.setBookmark({
          ownerId: ctx.ownerId,
          ...input,
        });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Feed item was not found"
        ) {
          throw new TRPCError({ code: "NOT_FOUND", message: error.message });
        }
        throw error;
      }
    }),
  undoReadState: protectedProcedure
    .input(undoReadStateInputSchema)
    .mutation(({ ctx, input }) =>
      feedRepository.undoReadState({ ownerId: ctx.ownerId, ...input }),
    ),
  navigation: protectedProcedure.query(({ ctx }) =>
    navigationRepository.getSnapshot(ctx.ownerId),
  ),
  // A guest owns the curated nineteen and their fetches coalesce through the
  // same lease as anyone else's, so refreshing is theirs too. Only the interval
  // preference stays behind an account.
  refresh: protectedProcedure
    .input(refreshInputSchema)
    .mutation(async ({ ctx, input }) => {
      if (!ctx.refreshFeeds) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Feed refreshing is not configured",
        });
      }
      const owned = await refreshRepository.markFeedsDue({
        ownerId: ctx.ownerId,
        feedIds: input.feedIds,
        now: new Date(),
      });
      if (owned.length === 0) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Those feeds were not found",
        });
      }
      return ctx.refreshFeeds(owned.map((row) => row.feedId));
    }),
  refreshStatus: protectedProcedure
    .input(refreshStatusInputSchema)
    .query(({ ctx, input }) =>
      refreshRepository.refreshStatus({
        ownerId: ctx.ownerId,
        scope: {
          categoryId: input.categoryId,
          feedId: input.feedId,
          uncategorized: input.uncategorized,
        },
        since: input.since ? new Date(input.since) : null,
      }),
    ),
  assignCategory: registeredProcedure
    .input(assignCategoryInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await navigationRepository.assignSubscriptionCategory(
          ctx.ownerId,
          input.subscriptionId,
          input.categoryId,
        );
      } catch (error) {
        if (error instanceof NavigationResourceNotFoundError) {
          throw navigationResourceError(error.message);
        }
        throw error;
      }
    }),
  updateSubscription: registeredProcedure
    .input(updateSubscriptionInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await feedRepository.updateSubscription({
          ownerId: ctx.ownerId,
          ...input,
        });
      } catch (error) {
        if (error instanceof SubscriptionNotFoundError) {
          throw new TRPCError({ code: "NOT_FOUND", message: error.message });
        }
        throw error;
      }
    }),
  removeSubscription: registeredProcedure
    .input(removeSubscriptionInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await feedRepository.removeSubscription(
          ctx.ownerId,
          input.subscriptionId,
        );
      } catch (error) {
        if (error instanceof SubscriptionNotFoundError) {
          throw new TRPCError({ code: "NOT_FOUND", message: error.message });
        }
        throw error;
      }
    }),
  subscribe: registeredProcedure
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
