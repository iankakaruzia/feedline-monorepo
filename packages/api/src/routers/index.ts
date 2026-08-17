import { protectedProcedure, publicProcedure, router } from "../index";

export const appRouter = router({
  healthCheck: publicProcedure.query(() => {
    return "OK";
  }),
  privateData: protectedProcedure.query(({ ctx }) => {
    return {
      message: "This is private",
      ownerId: ctx.ownerId,
      isGuest: ctx.isGuest,
    };
  }),
});
export type AppRouter = typeof appRouter;
