import { describe, expect, it, vi } from "vitest";

const {
  finalizeExpired,
  listSaved,
  markAllAsRead,
  markFeedsDue,
  removeSubscription,
  setBookmark,
  setItemReadState,
  transaction,
  undoReadState,
  updateSubscription,
} = vi.hoisted(() => ({
  finalizeExpired: vi.fn().mockResolvedValue(null),
  listSaved: vi.fn(),
  markAllAsRead: vi.fn(),
  markFeedsDue: vi.fn(),
  removeSubscription: vi.fn(),
  setBookmark: vi.fn(),
  setItemReadState: vi.fn(),
  transaction: vi.fn(),
  undoReadState: vi.fn(),
  updateSubscription: vi.fn(),
}));

vi.mock("@feedline-monorepo/db", async () => {
  const pagination = await import("@feedline-monorepo/db/item-pagination");
  const search = await import("@feedline-monorepo/db/item-search");
  const bookmarks = await import("@feedline-monorepo/db/bookmark-pagination");

  return {
    bookmarkRepository: { listSaved, setBookmark },
    savedItemsInputSchema: bookmarks.savedItemsInputSchema,
    setBookmarkInputSchema: bookmarks.setBookmarkInputSchema,
    categoryRepository: { finalizeExpired },
    db: { transaction },
    reindexCategories: vi.fn(),
    feedRepository: {
      getItem: vi.fn(),
      getItemNavigation: vi.fn(),
      listItems: vi.fn(),
      listSubscriptions: vi.fn(),
      markAllAsRead,
      removeSubscription,
      searchItems: vi.fn(),
      setItemReadState,
      undoReadState,
      updateSubscription,
    },
    navigationRepository: {
      assignSubscriptionCategory: vi.fn(),
      getSnapshot: vi.fn(),
    },
    refreshRepository: {
      healthSummary: vi.fn(),
      markFeedsDue,
      refreshStatus: vi.fn(),
    },
    NavigationResourceNotFoundError: class extends Error {},
    SubscriptionNotFoundError: class extends Error {},
    itemDetailInputSchema: pagination.itemDetailInputSchema,
    itemNavigationInputSchema: pagination.itemNavigationInputSchema,
    itemPageInputSchema: pagination.itemPageInputSchema,
    markAllAsReadInputSchema: pagination.markAllAsReadInputSchema,
    setItemReadStateInputSchema: pagination.setItemReadStateInputSchema,
    undoReadStateInputSchema: pagination.undoReadStateInputSchema,
    searchItemsInputSchema: search.searchItemsInputSchema,
  };
});

import { appRouter } from "./index";

const subscriptionId = "00000000-0000-4000-8000-000000000001";
const categoryId = "00000000-0000-4000-8000-000000000002";
const itemId = "00000000-0000-4000-8000-000000000003";
const feedId = "00000000-0000-4000-8000-000000000004";

const refreshFeeds = vi.fn();

function createCaller(isGuest: boolean) {
  return appRouter.createCaller({
    auth: null,
    authorization: { ownerId: isGuest ? "guest-a" : "owner-a", isGuest },
    session: {} as never,
    feedFetchGateway: {
      fetch: vi.fn().mockResolvedValue({ status: "not_modified" }),
    },
    refreshFeeds,
  });
}

const guest = createCaller(true);
const registered = createCaller(false);

describe("guest feed management authorization", () => {
  const forbiddenMutations: Array<[string, () => Promise<unknown>]> = [
    ["subscribe", () => guest.ingestion.subscribe({ url: "https://a.dev" })],
    [
      "assignCategory",
      () => guest.ingestion.assignCategory({ subscriptionId, categoryId }),
    ],
    [
      "updateSubscription",
      () =>
        guest.ingestion.updateSubscription({
          subscriptionId,
          customTitle: "Mine",
        }),
    ],
    [
      "removeSubscription",
      () => guest.ingestion.removeSubscription({ subscriptionId }),
    ],
    [
      "createCategory",
      () => guest.preferences.createCategory({ revision: 0, name: "Tech" }),
    ],
    [
      "renameCategory",
      () =>
        guest.preferences.renameCategory({
          revision: 0,
          categoryId,
          name: "Tech",
        }),
    ],
    [
      "reorderCategories",
      () =>
        guest.preferences.reorderCategories({
          revision: 0,
          orderedCategoryIds: [categoryId],
        }),
    ],
    [
      "requestDeleteCategory",
      () =>
        guest.preferences.requestDeleteCategory({ revision: 0, categoryId }),
    ],
    [
      "undoDeleteCategory",
      () => guest.preferences.undoDeleteCategory({ revision: 0, categoryId }),
    ],
    [
      "update with a refresh interval",
      () => guest.preferences.update({ revision: 0, refreshInterval: 900 }),
    ],
    [
      "update with a timezone",
      () => guest.preferences.update({ revision: 0, timezone: "UTC" }),
    ],
  ];

  it.each(forbiddenMutations)(
    "refuses guest %s without a database write",
    async (_name, call) => {
      transaction.mockClear();
      markFeedsDue.mockClear();
      updateSubscription.mockClear();
      removeSubscription.mockClear();

      await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(transaction).not.toHaveBeenCalled();
      expect(markFeedsDue).not.toHaveBeenCalled();
      expect(updateSubscription).not.toHaveBeenCalled();
      expect(removeSubscription).not.toHaveBeenCalled();
    },
  );

  it("does not leak internals in the refusal message", async () => {
    await expect(
      guest.ingestion.removeSubscription({ subscriptionId }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Create an account to manage feeds and reading preferences.",
    });
  });

  it("allows a guest to change only the layout preference", async () => {
    transaction.mockClear();
    transaction.mockResolvedValueOnce("layout-updated");

    await expect(
      guest.preferences.update({ revision: 0, layout: "compact" }),
    ).resolves.toBe("layout-updated");
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("allows guest read-state mutations", async () => {
    setItemReadState.mockResolvedValueOnce({ itemId, isRead: true });
    markAllAsRead.mockResolvedValueOnce({
      changedCount: 2,
      operationId: "operation-a",
    });
    undoReadState.mockResolvedValueOnce({ restoredCount: 2 });

    await expect(
      guest.ingestion.setItemReadState({ itemId, isRead: true }),
    ).resolves.toEqual({ itemId, isRead: true });
    await expect(guest.ingestion.markAllAsRead({})).resolves.toEqual({
      changedCount: 2,
      operationId: "operation-a",
    });
    await expect(
      guest.ingestion.undoReadState({ operationId: itemId }),
    ).resolves.toEqual({ restoredCount: 2 });
    expect(setItemReadState).toHaveBeenCalledWith({
      ownerId: "guest-a",
      itemId,
      isRead: true,
    });
  });

  // A guest's saved list is their own row set, carried over if they sign up and
  // purged with them if they do not, so saving is a reading action, not management.
  it("allows a guest to build and read their saved list", async () => {
    setBookmark.mockResolvedValueOnce({
      itemId,
      bookmarked: true,
      savedAt: new Date("2026-09-07T12:00:00.000Z"),
      savedCount: 1,
    });
    listSaved.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      savedCount: 1,
      matchCount: 1,
    });

    await expect(
      guest.ingestion.setBookmark({ itemId, bookmarked: true }),
    ).resolves.toMatchObject({ bookmarked: true, savedCount: 1 });
    await expect(guest.ingestion.savedItems({})).resolves.toMatchObject({
      savedCount: 1,
    });

    expect(setBookmark).toHaveBeenCalledWith({
      ownerId: "guest-a",
      itemId,
      bookmarked: true,
    });
    expect(listSaved).toHaveBeenCalledWith("guest-a", {
      sort: "saved",
      limit: 25,
    });
  });

  // Refreshing is not feed management: a guest owns the curated subscriptions
  // and the fetch coalesces through the same lease as anyone else's.
  it("lets a guest refresh their own feeds", async () => {
    markFeedsDue.mockClear();
    markFeedsDue.mockResolvedValueOnce([{ subscriptionId, feedId }]);
    refreshFeeds.mockClear();
    refreshFeeds.mockResolvedValueOnce({
      results: [{ feedId, outcome: "unchanged" }],
    });

    await expect(
      guest.ingestion.refresh({ feedIds: [feedId] }),
    ).resolves.toEqual({ results: [{ feedId, outcome: "unchanged" }] });
    expect(markFeedsDue).toHaveBeenCalledWith({
      ownerId: "guest-a",
      feedIds: [feedId],
      now: expect.any(Date),
    });
    expect(refreshFeeds).toHaveBeenCalledWith([feedId]);
  });

  it("refuses a refresh of feeds the reader does not follow", async () => {
    markFeedsDue.mockClear();
    markFeedsDue.mockResolvedValueOnce([]);
    refreshFeeds.mockClear();

    await expect(
      guest.ingestion.refresh({ feedIds: [feedId] }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(refreshFeeds).not.toHaveBeenCalled();
  });

  it("keeps registered feed management and preferences reachable", async () => {
    markFeedsDue.mockClear();
    markFeedsDue.mockResolvedValueOnce([{ subscriptionId, feedId }]);
    refreshFeeds.mockClear();
    refreshFeeds.mockResolvedValueOnce({
      results: [{ feedId, outcome: "updated", newItemCount: 2 }],
    });
    updateSubscription.mockResolvedValueOnce({ id: subscriptionId });
    transaction.mockClear();
    transaction.mockResolvedValueOnce({ snapshot: "category-created" });
    transaction.mockResolvedValueOnce("timezone-updated");

    await expect(
      registered.ingestion.refresh({ feedIds: [feedId] }),
    ).resolves.toEqual({
      results: [{ feedId, outcome: "updated", newItemCount: 2 }],
    });
    await expect(
      registered.ingestion.updateSubscription({
        subscriptionId,
        customTitle: "Mine",
      }),
    ).resolves.toEqual({ id: subscriptionId });
    await expect(
      registered.preferences.createCategory({ revision: 0, name: "Tech" }),
    ).resolves.toBe("category-created");
    await expect(
      registered.preferences.update({ revision: 0, timezone: "UTC" }),
    ).resolves.toBe("timezone-updated");
    expect(markFeedsDue).toHaveBeenCalledWith({
      ownerId: "owner-a",
      feedIds: [feedId],
      now: expect.any(Date),
    });
  });
});
