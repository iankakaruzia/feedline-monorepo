import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";

import { categoryMutationError } from "./category-errors";

describe("category mutation error boundary", () => {
  it("sanitizes unexpected errors as internal failures", () => {
    try {
      categoryMutationError(new Error("password=secret database internals"));
      throw new Error("expected categoryMutationError to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect(error).toMatchObject({
        code: "INTERNAL_SERVER_ERROR",
        message: "Category mutation failed",
      });
      expect(JSON.stringify(error)).not.toContain("password=secret");
    }
  });

  it("keeps known duplicate errors as bad requests", () => {
    expect(() => categoryMutationError({ code: "23505" })).toThrowError(
      "A category with that name already exists",
    );
  });
});
