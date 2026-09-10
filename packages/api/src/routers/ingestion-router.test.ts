import { describe, expect, it, vi } from "vitest";

const {
  getItem,
  getItemNavigation,
  listItems,
  listSaved,
  searchItems,
  setBookmark,
  setItemReadState,
  markAllAsRead,
  undoReadState,
} = vi.hoisted(() => ({
  getItem: vi.fn(),
  getItemNavigation: vi.fn(),
  listItems: vi.fn(),
  listSaved: vi.fn(),
  searchItems: vi.fn(),
  setBookmark: vi.fn(),
  setItemReadState: vi.fn(),
  markAllAsRead: vi.fn(),
  undoReadState: vi.fn(),
}));

vi.mock("@feedline-monorepo/db", async () => {
  const { itemPageInputSchema } = await import(
    "@feedline-monorepo/db/item-pagination"
  );
  const bookmarkPagination = await import(
    "@feedline-monorepo/db/bookmark-pagination"
  );
  return {
    bookmarkRepository: { listSaved, setBookmark },
    savedItemsInputSchema: bookmarkPagination.savedItemsInputSchema,
    setBookmarkInputSchema: bookmarkPagination.setBookmarkInputSchema,
    feedRepository: {
      getItem,
      getItemNavigation,
      listItems,
      searchItems,
      setItemReadState,
      markAllAsRead,
      undoReadState,
    },
    itemPageInputSchema,
    searchItemsInputSchema: (await import("@feedline-monorepo/db/item-search"))
      .searchItemsInputSchema,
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
  refreshFeeds: undefined,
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

  it("passes the uncategorized destination and refuses it beside another", async () => {
    listItems.mockClear();
    listItems.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      itemCount: 1,
      unreadCount: 1,
    });

    await expect(
      caller.ingestion.items({ uncategorized: true }),
    ).resolves.toMatchObject({ itemCount: 1 });
    expect(listItems).toHaveBeenCalledWith("owner-a", {
      uncategorized: true,
      limit: 25,
    });
    await expect(
      caller.ingestion.items({
        uncategorized: true,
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

  it("searches within the protected owner's scope", async () => {
    searchItems.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      totalCount: 0,
      truncated: false,
    });

    await expect(
      caller.ingestion.searchItems({ query: "postgres" }),
    ).resolves.toEqual({
      items: [],
      nextCursor: null,
      totalCount: 0,
      truncated: false,
    });
    expect(searchItems).toHaveBeenCalledWith("owner-a", {
      query: "postgres",
      sort: "relevance",
      limit: 25,
    });
  });

  it("passes search filters through and refuses a feed and category together", async () => {
    searchItems.mockClear();
    searchItems.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      totalCount: 0,
      truncated: false,
    });

    await caller.ingestion.searchItems({
      query: "postgres",
      categoryId: "00000000-0000-4000-8000-000000000001",
      from: "2026-01-01",
      to: "2026-02-01",
      sort: "newest",
    });
    expect(searchItems).toHaveBeenCalledWith("owner-a", {
      query: "postgres",
      categoryId: "00000000-0000-4000-8000-000000000001",
      from: "2026-01-01",
      to: "2026-02-01",
      sort: "newest",
      limit: 25,
    });

    await expect(
      caller.ingestion.searchItems({
        query: "postgres",
        feedId: "00000000-0000-4000-8000-000000000002",
        categoryId: "00000000-0000-4000-8000-000000000003",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects an empty query, a stale cursor, and a client owner ID", async () => {
    await expect(
      caller.ingestion.searchItems({ query: "   " }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    searchItems.mockRejectedValueOnce(new Error("Invalid search cursor"));
    await expect(
      caller.ingestion.searchItems({ query: "postgres", cursor: "stale" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "The search cursor is invalid. Run the search again.",
    });

    await expect(
      caller.ingestion.searchItems({
        query: "postgres",
        ownerId: "other-owner",
      } as never),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("refuses to search without a session", async () => {
    const anonymous = appRouter.createCaller({
      auth: null,
      authorization: null,
      session: null,
      feedFetchGateway: undefined,
      refreshFeeds: undefined,
    } as never);

    await expect(
      anonymous.ingestion.searchItems({ query: "postgres" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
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

    await expect(
      caller.ingestion.markAllAsRead({ uncategorized: true }),
    ).resolves.toEqual({ changedCount: 1, operationId: "operation-a" });
    expect(markAllAsRead).toHaveBeenLastCalledWith({
      ownerId: "owner-a",
      uncategorized: true,
    });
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

describe("saved items router", () => {
  it("passes the whole saved page request through to the repository", async () => {
    listSaved.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      savedCount: 0,
      matchCount: 0,
    });

    await caller.ingestion.savedItems({ sort: "published", query: "postgres" });

    expect(listSaved).toHaveBeenCalledWith("owner-a", {
      sort: "published",
      query: "postgres",
      limit: 25,
    });
  });

  it("tells a reader to reload the list when the cursor no longer fits", async () => {
    listSaved.mockRejectedValueOnce(new Error("Invalid saved cursor"));

    await expect(
      caller.ingestion.savedItems({ cursor: "stale" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "The saved list cursor is invalid. Load the list again.",
    });
  });

  it("does not disguise an unexpected failure as a bad request", async () => {
    listSaved.mockRejectedValueOnce(new Error("connection terminated"));

    await expect(caller.ingestion.savedItems({})).rejects.toMatchObject({
      message: "connection terminated",
    });
  });

  it("saves an item for the owner the session identifies", async () => {
    setBookmark.mockResolvedValueOnce({
      itemId: "00000000-0000-4000-8000-000000000009",
      bookmarked: true,
      savedAt: new Date("2026-09-07T12:00:00.000Z"),
      savedCount: 1,
    });

    await caller.ingestion.setBookmark({
      itemId: "00000000-0000-4000-8000-000000000009",
      bookmarked: true,
    });

    expect(setBookmark).toHaveBeenCalledWith({
      ownerId: "owner-a",
      itemId: "00000000-0000-4000-8000-000000000009",
      bookmarked: true,
    });
  });

  it("maps saving an item the reader does not follow to NOT_FOUND", async () => {
    setBookmark.mockRejectedValueOnce(new Error("Feed item was not found"));

    await expect(
      caller.ingestion.setBookmark({
        itemId: "00000000-0000-4000-8000-000000000010",
        bookmarked: true,
      }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Feed item was not found",
    });
  });
});
