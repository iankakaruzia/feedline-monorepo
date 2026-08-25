import { describe, expect, it, vi } from "vitest";

vi.mock("@feedline-monorepo/db", () => ({
  categoryRepository: { finalizeExpired: vi.fn() },
  db: {},
  reindexCategories: vi.fn(),
}));

import { categoryRepository } from "@feedline-monorepo/db";
import { finalizeExpiredCategories } from "./preferences";

describe("preference category maintenance", () => {
  it("does not fail when expiration finalization fails", async () => {
    vi.spyOn(categoryRepository, "finalizeExpired").mockRejectedValueOnce(
      new Error("database unavailable"),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(finalizeExpiredCategories()).resolves.toBeNull();
    expect(error).toHaveBeenCalledWith("Category finalization failed", "Error");

    error.mockRestore();
    vi.restoreAllMocks();
  });
});
