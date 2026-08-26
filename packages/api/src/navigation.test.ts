import { describe, expect, it } from "vitest";

import {
  assignCategoryInputSchema,
  navigationResourceError,
} from "./navigation";

describe("navigation API contract", () => {
  it("accepts a nullable category for Uncategorized", () => {
    expect(
      assignCategoryInputSchema.parse({
        subscriptionId: "00000000-0000-4000-8000-000000000001",
        categoryId: null,
      }),
    ).toEqual({
      subscriptionId: "00000000-0000-4000-8000-000000000001",
      categoryId: null,
    });
  });

  it("maps missing navigation resources to NOT_FOUND", () => {
    expect(navigationResourceError("Category was not found")).toMatchObject({
      code: "NOT_FOUND",
      message: "Category was not found",
    });
  });
});
