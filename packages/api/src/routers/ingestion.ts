import { refreshRepository } from "@feedline-monorepo/db";
import { protectedProcedure, router } from "../index";

export const ingestionRouter = router({
  health: protectedProcedure.query(() => refreshRepository.healthSummary()),
});
