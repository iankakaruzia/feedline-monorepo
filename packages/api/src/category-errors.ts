import { TRPCError } from "@trpc/server";

export function categoryMutationError(error: unknown): never {
  if (error instanceof TRPCError) throw error;
  let cause: unknown = error;
  while (cause && typeof cause === "object") {
    if ("code" in cause && cause.code === "23505") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "A category with that name already exists",
      });
    }
    cause = "cause" in cause ? cause.cause : null;
  }
  if (
    error instanceof Error &&
    (error.message === "Category not found" ||
      error.message === "Category not found or delete window expired")
  ) {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
  }
  throw new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "Category mutation failed",
  });
}
