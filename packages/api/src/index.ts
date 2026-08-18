import { initTRPC, TRPCError } from "@trpc/server";

import type { Context } from "./context";

export const t = initTRPC.context<Context>().create({
  errorFormatter({ shape, error }) {
    const cause = error.cause;
    const preferenceConflict =
      cause &&
      typeof cause === "object" &&
      "type" in cause &&
      cause.type === "preference-conflict" &&
      "snapshot" in cause
        ? cause.snapshot
        : null;

    return {
      ...shape,
      data: {
        ...shape.data,
        preferenceConflict,
      },
    };
  },
});

export const router = t.router;

export const publicProcedure = t.procedure;

export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.session || !ctx.authorization) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Authentication required",
      cause: "No session",
    });
  }
  return next({
    ctx: {
      ...ctx,
      session: ctx.session,
      authorization: ctx.authorization,
      ownerId: ctx.authorization.ownerId,
      isGuest: ctx.authorization.isGuest,
    },
  });
});
