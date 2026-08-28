import { describe, expect, it, vi } from "vitest";

const {
  getItem,
  getItemNavigation,
  listItems,
  setItemReadState,
  markAllAsRead,
  undoReadState,
} = vi.hoisted(() => ({
  getItem: vi.fn(),
  getItemNavigation: vi.fn(),
  listItems: vi.fn(),
  setItemReadState: vi.fn(),
  markAllAsRead: vi.fn(),
  undoReadState: vi.fn(),
}));

vi.mock("@feedline-monorepo/db", async () => {
  const { itemPageInputSchema } = await import(
    "@feedline-monorepo/db/item-pagination"
  );
  return {
    feedRepository: {
      getItem,
      getItemNavigation,
      listItems,
      setItemReadState,
      markAllAsRead,
      undoReadState,
    },
    itemPageInputSchema,
    itemDetailInputSchema: (
      await import("@feedline-monorepo/db/item-pagination")
    ).itemDetailInputSchema,
    itemNavigationInputSchema: (
      await import("@feedline-monorepo/db/item-pagination")
    ).itemNavigationInputSchema,
    markAllAsReadInputSchema: (
      await import("@feedline-monorepo/db/item-pagination")
    ).markAllAsReadInputSchema,
    setItemReadStateInputSchema: (
      await import("@feedline-monorepo/db/item-pagination")
    ).setItemReadStateInputSchema,
    undoReadStateInputSchema: (
      await import("@feedline-monorepo/db/item-pagination")
    ).undoReadStateInputSchema,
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
  it("queries one item for the protected owner", async () => {
    getItem.mockResolvedValueOnce({ id: "item-a", title: "Article" });

    await expect(
      caller.ingestion.item({
        itemId: "00000000-0000-4000-8000-000000000001",
      }),
    ).resolves.toEqual({ id: "item-a", title: "Article" });
    expect(getItem).toHaveBeenCalledWith(
      "owner-a",
      "00000000-0000-4000-8000-000000000001",
    );
  });

  it("maps a missing item to NOT_FOUND", async () => {
    getItem.mockResolvedValueOnce(null);

    await expect(
      caller.ingestion.item({
        itemId: "00000000-0000-4000-8000-000000000002",
      }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Feed item was not found",
    });
  });

  it("queries adjacent items within the protected scope", async () => {
    getItemNavigation.mockResolvedValueOnce({
      previous: { id: "item-newer" },
      next: { id: "item-older" },
    });

    await expect(
      caller.ingestion.itemNavigation({
        itemId: "00000000-0000-4000-8000-000000000003",
        categoryId: "00000000-0000-4000-8000-000000000004",
      }),
    ).resolves.toEqual({
      previous: { id: "item-newer" },
      next: { id: "item-older" },
    });
    expect(getItemNavigation).toHaveBeenCalledWith("owner-a", {
      itemId: "00000000-0000-4000-8000-000000000003",
      categoryId: "00000000-0000-4000-8000-000000000004",
    });
  });

  it("maps missing adjacent navigation to NOT_FOUND", async () => {
    getItemNavigation.mockResolvedValueOnce(null);

    await expect(
      caller.ingestion.itemNavigation({
        itemId: "00000000-0000-4000-8000-000000000005",
      }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Feed item was not found",
    });
  });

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

  it("sets one item read state for the protected owner", async () => {
    setItemReadState.mockResolvedValueOnce({ itemId: "item-a", isRead: true });

    await expect(
      caller.ingestion.setItemReadState({
        itemId: "00000000-0000-4000-8000-000000000004",
        isRead: true,
      }),
    ).resolves.toEqual({ itemId: "item-a", isRead: true });
    expect(setItemReadState).toHaveBeenCalledWith({
      ownerId: "owner-a",
      itemId: "00000000-0000-4000-8000-000000000004",
      isRead: true,
    });
  });

  it("marks a complete feed, category, or global scope", async () => {
    markAllAsRead.mockResolvedValue({
      changedCount: 1,
      operationId: "operation-a",
    });

    await expect(
      caller.ingestion.markAllAsRead({
        categoryId: "00000000-0000-4000-8000-000000000001",
      }),
    ).resolves.toEqual({ changedCount: 1, operationId: "operation-a" });
    expect(markAllAsRead).toHaveBeenCalledWith({
      ownerId: "owner-a",
      categoryId: "00000000-0000-4000-8000-000000000001",
    });

    await expect(caller.ingestion.markAllAsRead({})).resolves.toEqual({
      changedCount: 1,
      operationId: "operation-a",
    });
    expect(markAllAsRead).toHaveBeenLastCalledWith({ ownerId: "owner-a" });
  });

  it("passes the bulk undo operation ID without allowing a client owner", async () => {
    undoReadState.mockResolvedValueOnce({ restoredCount: 1 });

    await expect(
      caller.ingestion.undoReadState({
        operationId: "00000000-0000-4000-8000-000000000005",
      }),
    ).resolves.toEqual({ restoredCount: 1 });
    expect(undoReadState).toHaveBeenCalledWith({
      ownerId: "owner-a",
      operationId: "00000000-0000-4000-8000-000000000005",
    });
  });
});
