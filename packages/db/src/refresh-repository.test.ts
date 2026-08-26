import { describe, expect, it, vi } from "vitest";

import { createRefreshRepository } from "./refresh-repository";

describe("refresh repository retry", () => {
  it("only queues a feed when the subscription belongs to the owner", async () => {
    const limit = vi.fn().mockResolvedValue([]);
    const update = vi.fn();
    const database = {
      select: vi.fn(() => ({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({ limit }),
          }),
        }),
      })),
      update,
    } as never;

    const result = await createRefreshRepository(database).retryFeed({
      ownerId: "owner-1",
      subscriptionId: "subscription-1",
      now: new Date("2026-08-25T00:00:00.000Z"),
    });

    expect(result).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("queues an owned feed immediately without changing its health", async () => {
    const set = vi.fn(() => ({ where: updateWhere }));
    const updateWhere = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: "feed-1" }]),
    });
    const database = {
      select: vi.fn(() => ({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([{ feedId: "feed-1" }]),
            }),
          }),
        }),
      })),
      update: vi.fn(() => ({ set })),
    } as never;

    await expect(
      createRefreshRepository(database).retryFeed({
        ownerId: "owner-1",
        subscriptionId: "subscription-1",
        now: new Date("2026-08-25T00:00:00.000Z"),
      }),
    ).resolves.toBe("queued");
    expect(set).toHaveBeenCalledWith({
      nextFetchAt: new Date("2026-08-25T00:00:00.000Z"),
      retryAt: null,
      updatedAt: new Date("2026-08-25T00:00:00.000Z"),
    });
    expect(updateWhere).toHaveBeenCalled();
  });

  it("reports an already-running refresh instead of claiming it was queued", async () => {
    const database = {
      select: vi
        .fn()
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    feedId: "feed-1",
                    leaseExpiresAt: new Date("2026-08-25T00:01:00.000Z"),
                  },
                ]),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue([
                  { leaseExpiresAt: new Date("2026-08-25T00:01:00.000Z") },
                ]),
            }),
          }),
        }),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        })),
      })),
    } as never;

    await expect(
      createRefreshRepository(database).retryFeed({
        ownerId: "owner-1",
        subscriptionId: "subscription-1",
        now: new Date("2026-08-25T00:00:00.000Z"),
      }),
    ).resolves.toBe("in_progress");
  });
});
