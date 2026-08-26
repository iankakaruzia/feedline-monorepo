import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { listItems } = vi.hoisted(() => ({ listItems: vi.fn() }));

vi.mock("@feedline-monorepo/db", () => ({
  feedRepository: { listItems },
  itemPageInputSchema: z
    .object({
      cursor: z.string().min(1).optional(),
      limit: z.number().int().min(1).max(100).default(25),
    })
    .strict(),
  navigationRepository: {
    getSnapshot: vi.fn(),
    assignSubscriptionCategory: vi.fn(),
  },
  refreshRepository: { healthSummary: vi.fn(), retryFeed: vi.fn() },
  NavigationResourceNotFoundError: class extends Error {},
  SubscriptionNotFoundError: class extends Error {},
}));

import { appRouter } from "./index";

const caller = appRouter.createCaller({
  auth: null,
  authorization: { ownerId: "owner-a", isGuest: false },
  session: {} as never,
  feedFetchGateway: undefined,
});

describe("ingestion items router", () => {
  it("queries items for the protected owner", async () => {
    listItems.mockResolvedValueOnce({ items: [], nextCursor: null });

    await expect(caller.ingestion.items({ limit: 20 })).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    expect(listItems).toHaveBeenCalledWith("owner-a", { limit: 20 });
  });

  it("rejects malformed cursors and client owner IDs", async () => {
    listItems.mockRejectedValueOnce(new Error("Invalid item cursor"));
    await expect(
      caller.ingestion.items({ cursor: "not-a-cursor" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.ingestion.items({ ownerId: "other-owner" } as never),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
