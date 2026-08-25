import { TRPCError } from "@trpc/server";
import { z } from "zod";

export const assignCategoryInputSchema = z.object({
  subscriptionId: z.string().uuid(),
  categoryId: z.string().uuid().nullable(),
});

export function navigationResourceError(message: string) {
  return new TRPCError({
    code: "NOT_FOUND",
    message,
  });
}

export function isNavigationResourceNotFound(error: unknown) {
  return (
    error instanceof Error && error.name === "NavigationResourceNotFoundError"
  );
}
