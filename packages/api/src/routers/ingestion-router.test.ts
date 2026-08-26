import { describe, expect, it, vi } from "vitest";

const { listItems } = vi.hoisted(() => ({ listItems: vi.fn() }));

vi.mock("@feedline-monorepo/db", async () => {
  const { itemPageInputSchema } = await import(
    "@feedline-monorepo/db/item-pagination"
  );
  return {
    feedRepository: { listItems },
    itemPageInputSchema,
    navigationRepository: {
      getSnapshot: vi.fn(),
      assignSubscriptionCategory: vi.fn(),
    },
    refreshRepository: { healthSummary: vi.fn(), retryFeed: vi.fn() },
    NavigationResourceNotFoundError: class extends Error {},
    SubscriptionNotFoundError: class extends Error {},
  };
});

import { appRouter } from "./index";

const caller = appRouter.createCaller({
  auth: null,
  authorization: { ownerId: "owner-a", isGuest: false },
  session: {} as never,
  feedFetchGateway: undefined,
});

describe("ingestion items router", () => {
  it("queries items for the protected owner", async () => {
    listItems.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      itemCount: 0,
      unreadCount: 0,
    });

    await expect(caller.ingestion.items({ limit: 20 })).resolves.toEqual({
      items: [],
      nextCursor: null,
      itemCount: 0,
      unreadCount: 0,
    });
    expect(listItems).toHaveBeenCalledWith("owner-a", { limit: 20 });
  });

  it("passes a feed or category destination without accepting both", async () => {
    listItems.mockClear();
    listItems.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      itemCount: 3,
      unreadCount: 2,
    });

    await expect(
      caller.ingestion.items({
        categoryId: "00000000-0000-4000-8000-000000000001",
      }),
    ).resolves.toMatchObject({ itemCount: 3, unreadCount: 2 });
    expect(listItems).toHaveBeenCalledWith("owner-a", {
      categoryId: "00000000-0000-4000-8000-000000000001",
      limit: 25,
    });
    await expect(
      caller.ingestion.items({
        feedId: "00000000-0000-4000-8000-000000000002",
        categoryId: "00000000-0000-4000-8000-000000000003",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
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
