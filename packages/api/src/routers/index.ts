import { protectedProcedure, publicProcedure, router } from "../index";
import { digestRouter } from "./digest";
import { ingestionRouter } from "./ingestion";
import { onboardingRouter } from "./onboarding";
import { opmlRouter } from "./opml";
import { preferencesRouter } from "./preferences";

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
  preferences: preferencesRouter,
  ingestion: ingestionRouter,
  digest: digestRouter,
  opml: opmlRouter,
  onboarding: onboardingRouter,
});
export type AppRouter = typeof appRouter;
