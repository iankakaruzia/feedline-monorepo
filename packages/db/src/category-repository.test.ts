import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import { createCategoryRepository } from "./category-repository";

type QueryResult = unknown[];

function fakeDatabase(
  results: QueryResult[] = [],
  insertError?: { call: number; error: Error },
) {
  let resultIndex = 0;
  let insertCall = 0;
  const conditions: string[] = [];
  const whereCalls: unknown[] = [];
  const valuesCalls: unknown[] = [];
  const tx = {
    insert: vi.fn(() => {
      insertCall += 1;
      if (insertError?.call === insertCall) throw insertError.error;
      return chain();
    }),
    select: vi.fn(() => chain()),
    update: vi.fn(() => chain()),
    delete: vi.fn(() => chain()),
    execute: vi.fn(async () => undefined),
  };

  function chain() {
    const builder = {
      values: vi.fn((values: unknown) => {
        valuesCalls.push(values);
        return builder;
      }),
      onConflictDoNothing: vi.fn(() => builder),
      set: vi.fn(() => builder),
      from: vi.fn(() => builder),
      where: vi.fn((condition: { getSQL?: () => unknown }) => {
        whereCalls.push(condition);
        if (condition?.getSQL) {
          conditions.push(
            new PgDialect().sqlToQuery(condition.getSQL() as never).sql,
          );
        }
        return builder;
      }),
      orderBy: vi.fn(() => builder),
      limit: vi.fn(() => builder),
      for: vi.fn(() => builder),
      returning: vi.fn(async () => results[resultIndex++] ?? []),
      // biome-ignore lint/suspicious/noThenProperty: Drizzle query builders are awaitable.
      then: (resolve: (value: unknown[]) => unknown) =>
        Promise.resolve(results[resultIndex++] ?? []).then(resolve),
    };
    return builder;
  }

  return {
    database: {
      transaction: vi.fn(async (callback: (value: typeof tx) => unknown) =>
        callback(tx),
      ),
    },
    tx,
    conditions,
    whereCalls,
    valuesCalls,
  };
}

describe("category repository", () => {
  it("appends after active rows and leaves pending rows out of active order", async () => {
    const category = {
      id: "new-category",
      ownerId: "owner-a",
      name: "News",
      normalizedName: "news",
      position: 1,
      pendingDeleteAt: null,
    };
    const fake = fakeDatabase([
      [],
      [{ ownerId: "owner-a", revision: 2 }],
      [
        {
          id: "active-category",
          position: 0,
          pendingDeleteAt: null,
        },
        {
          id: "pending-category",
          position: 1,
          pendingDeleteAt: new Date(),
        },
      ],
      [],
      [],
      [],
      [category],
    ]);

    const saved = await createCategoryRepository(fake.database as never).create(
      "owner-a",
      "News",
      "news",
    );

    expect(saved).toEqual(category);
    expect(fake.valuesCalls).toContainEqual({
      ownerId: "owner-a",
      name: "News",
      normalizedName: "news",
      position: 1,
    });
    expect(fake.database.transaction).toHaveBeenCalledOnce();
    expect(fake.tx.insert).toHaveBeenCalled();
  });

  it("never updates a category without both owner and category predicates", async () => {
    const fake = fakeDatabase([
      [],
      [{ ownerId: "owner-a", revision: 0 }],
      [
        {
          id: "category-a",
          ownerId: "owner-a",
          name: "Old",
          normalizedName: "old",
          position: 0,
          pendingDeleteAt: null,
        },
      ],
      [
        {
          id: "category-a",
          ownerId: "owner-a",
          name: "New",
          normalizedName: "new",
          position: 0,
          pendingDeleteAt: null,
        },
      ],
    ]);
    const repository = createCategoryRepository(fake.database as never);

    await repository.rename("owner-a", "category-a", "New", "new");

    expect(fake.tx.update).toHaveBeenCalledTimes(2);
    expect(fake.whereCalls).toHaveLength(3);
    expect(fake.conditions).toContain(
      '("category"."owner_id" = $1 and "category"."id" = $2 and "category"."pending_delete_at" is null)',
    );
  });

  it("surfaces duplicate normalized names without translating the database error", async () => {
    const duplicate = new Error("category_owner_name_unique");
    const fake = fakeDatabase(
      [[], [{ ownerId: "owner-a", revision: 0 }], [], []],
      {
        call: 2,
        error: duplicate,
      },
    );

    await expect(
      createCategoryRepository(fake.database as never).create(
        "owner-a",
        "News",
        "news",
      ),
    ).rejects.toBe(duplicate);
  });

  it("returns pending and restored categories through owner-scoped lifecycle writes", async () => {
    const saved = {
      id: "category-a",
      ownerId: "owner-a",
      name: "News",
      normalizedName: "news",
      position: 0,
      pendingDeleteAt: new Date(),
    };
    const fake = fakeDatabase([
      [],
      [{ ownerId: "owner-a", revision: 0 }],
      [saved],
      [],
      [],
      [{ ownerId: "owner-a", revision: 1 }],
      [{ ...saved, pendingDeleteAt: null }],
    ]);
    const repository = createCategoryRepository(fake.database as never);

    expect(
      await repository.requestDelete(
        "owner-a",
        "category-a",
        saved.pendingDeleteAt,
      ),
    ).toEqual(saved);
    expect(await repository.undoDelete("owner-a", "category-a")).toEqual({
      ...saved,
      pendingDeleteAt: null,
    });
    expect(fake.tx.update).toHaveBeenCalledTimes(4);
    expect(fake.whereCalls).toHaveLength(6);
    expect(fake.conditions).toContain(
      '("category"."owner_id" = $1 and "category"."id" = $2 and "category"."pending_delete_at" is null)',
    );
    expect(
      fake.conditions.some((condition) =>
        condition.includes('"category"."pending_delete_at" >'),
      ),
    ).toBe(true);
  });

  it("returns an empty finalization result when no expired candidates exist", async () => {
    const fake = fakeDatabase([[]]);

    await expect(
      createCategoryRepository(fake.database as never).finalizeExpired(
        1,
        new Date(),
      ),
    ).resolves.toEqual({
      finalizedOwnerIds: [],
      finalizedCategoryIds: [],
      ownerCount: 0,
      categoryCount: 0,
    });
  });

  it("finalizes a candidate only within its owner and updates subscriptions and positions", async () => {
    const expiredAt = new Date("2026-08-25T00:00:00Z");
    const expired = {
      id: "expired-category",
      ownerId: "owner-a",
      name: "Expired",
      normalizedName: "expired",
      position: 0,
      pendingDeleteAt: expiredAt,
    };
    const active = {
      ...expired,
      id: "active-category",
      name: "Active",
      normalizedName: "active",
      position: 1,
      pendingDeleteAt: null,
    };
    const fake = fakeDatabase([
      [expired],
      [],
      [{ ownerId: "owner-a", revision: 4 }],
      [expired, active],
      [],
      [],
      [],
      [],
      [],
    ]);

    await expect(
      createCategoryRepository(fake.database as never).finalizeExpired(
        1,
        new Date("2026-08-26T00:00:00Z"),
      ),
    ).resolves.toEqual({
      finalizedOwnerIds: ["owner-a"],
      finalizedCategoryIds: ["expired-category"],
      ownerCount: 1,
      categoryCount: 1,
    });

    expect(fake.tx.update).toHaveBeenCalledTimes(4);
    expect(fake.tx.delete).toHaveBeenCalledOnce();
    expect(fake.conditions).toContain(
      '("subscription"."owner_id" = $1 and "subscription"."category_id" in ($2))',
    );
    expect(fake.conditions).toContain(
      '("category"."owner_id" = $1 and "category"."id" in ($2))',
    );
    expect(fake.conditions).toContain(
      '("category"."owner_id" = $1 and "category"."id" = $2)',
    );
  });
});
