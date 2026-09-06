import { initTRPC, TRPCError } from "@trpc/server";

import type { Context } from "./context";
import { PreferenceConflictError } from "./preferences";

function getPreferenceConflictSnapshot(error: unknown) {
  let current: unknown = error;
  while (current && typeof current === "object") {
    if (current instanceof PreferenceConflictError) {
      return current.snapshot;
    }
    current = "cause" in current ? current.cause : null;
  }
  return null;
}

export const t = initTRPC.context<Context>().create({
  errorFormatter({ shape, error }) {
    const preferenceConflict = getPreferenceConflictSnapshot(error);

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

export function guestReadOnlyError() {
  return new TRPCError({
    code: "FORBIDDEN",
    message: "Create an account to manage feeds and reading preferences.",
  });
}

// Guests browse and read the curated collection but own no feed configuration,
// so every management mutation goes through here instead of repeating the check.
export const registeredProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.isGuest) throw guestReadOnlyError();
  return next();
});
