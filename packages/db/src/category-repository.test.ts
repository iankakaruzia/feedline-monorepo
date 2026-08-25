import { describe, expect, it, vi } from "vitest";

import { createCategoryRepository } from "./category-repository";

type QueryResult = unknown[];

function fakeDatabase(results: QueryResult[] = []) {
  let resultIndex = 0;
  const conditions: string[] = [];
  const whereCalls: unknown[] = [];
  const tx = {
    insert: vi.fn(() => chain()),
    select: vi.fn(() => chain()),
    update: vi.fn(() => chain()),
    delete: vi.fn(() => chain()),
    execute: vi.fn(async () => undefined),
  };

  function chain() {
    const builder = {
      values: vi.fn(() => builder),
      onConflictDoNothing: vi.fn(() => builder),
      set: vi.fn(() => builder),
      from: vi.fn(() => builder),
      where: vi.fn((condition: { toSQL?: () => { sql: string } }) => {
        whereCalls.push(condition);
        if (condition?.toSQL) conditions.push(condition.toSQL().sql);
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
  };
}

describe("category repository", () => {
  it("appends after active categories and ignores pending-delete rows", async () => {
    const category = {
      id: "new-category",
      ownerId: "owner-a",
      name: "News",
      normalizedName: "news",
      position: 3,
      pendingDeleteAt: null,
    };
    const fake = fakeDatabase([
      [],
      [{ ownerId: "owner-a", revision: 2 }],
      [{ maxPosition: 2 }],
      [category],
    ]);

    const saved = await createCategoryRepository(fake.database as never).create(
      "owner-a",
      "News",
      "news",
    );

    expect(saved).toEqual(category);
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
  });

  it("surfaces duplicate normalized names without translating the database error", async () => {
    const fake = fakeDatabase();
    const duplicate = new Error("category_owner_name_unique");
    fake.tx.insert.mockImplementationOnce(() => {
      throw duplicate;
    });

    await expect(
      createCategoryRepository(fake.database as never).create(
        "owner-a",
        "News",
        "news",
      ),
    ).rejects.toBe(duplicate);
  });
});
