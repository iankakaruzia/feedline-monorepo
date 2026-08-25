import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type * as schema from "./schema";
import { category, subscription, userPreference } from "./schema";

type Database = NodePgDatabase<typeof schema>;
type Transaction = Parameters<Database["transaction"]>[0] extends (
  tx: infer InnerTransaction,
) => unknown
  ? InnerTransaction
  : never;
export type FinalizeExpiredResult = {
  finalizedOwnerIds: string[];
  finalizedCategoryIds: string[];
  ownerCount: number;
  categoryCount: number;
};

export function createCategoryRepository(database: Database) {
  return {
    create(ownerId: string, name: string, normalizedName: string) {
      return database.transaction(async (tx) => {
        await lockPreference(tx, ownerId);
        const ownerCategories = await tx
          .select({
            id: category.id,
            position: category.position,
            pendingDeleteAt: category.pendingDeleteAt,
          })
          .from(category)
          .where(eq(category.ownerId, ownerId))
          .orderBy(asc(category.position), asc(category.id))
          .for("update");
        const activeCount = ownerCategories.filter(
          (item) => item.pendingDeleteAt === null,
        ).length;
        await reindexCategories(tx, ownerId, ownerCategories);
        const [saved] = await tx
          .insert(category)
          .values({
            ownerId,
            name,
            normalizedName,
            position: activeCount,
          })
          .returning();
        if (!saved) throw new Error("Category insert returned no category");
        await incrementRevision(tx, ownerId);
        return saved;
      });
    },

    rename(
      ownerId: string,
      categoryId: string,
      name: string,
      normalizedName: string,
    ) {
      return database.transaction(async (tx) => {
        await lockPreference(tx, ownerId);
        const [saved] = await tx
          .update(category)
          .set({ name, normalizedName, updatedAt: new Date() })
          .where(
            and(
              eq(category.ownerId, ownerId),
              eq(category.id, categoryId),
              isNull(category.pendingDeleteAt),
            ),
          )
          .returning();
        if (saved) await incrementRevision(tx, ownerId);
        return saved ?? null;
      });
    },

    requestDelete(ownerId: string, categoryId: string, pendingDeleteAt: Date) {
      return database.transaction(async (tx) => {
        await lockPreference(tx, ownerId);
        const [saved] = await tx
          .update(category)
          .set({ pendingDeleteAt, updatedAt: new Date() })
          .where(
            and(
              eq(category.ownerId, ownerId),
              eq(category.id, categoryId),
              isNull(category.pendingDeleteAt),
            ),
          )
          .returning();
        if (saved) await incrementRevision(tx, ownerId);
        return saved ?? null;
      });
    },

    undoDelete(ownerId: string, categoryId: string) {
      return database.transaction(async (tx) => {
        await lockPreference(tx, ownerId);
        const [saved] = await tx
          .update(category)
          .set({ pendingDeleteAt: null, updatedAt: new Date() })
          .where(
            and(
              eq(category.ownerId, ownerId),
              eq(category.id, categoryId),
              and(
                isNotNull(category.pendingDeleteAt),
                gt(category.pendingDeleteAt, new Date()),
              ),
            ),
          )
          .returning();
        if (saved) await incrementRevision(tx, ownerId);
        return saved ?? null;
      });
    },

    async finalizeExpired(
      limit: number,
      now: Date,
    ): Promise<FinalizeExpiredResult> {
      const candidates = await database.transaction(async (tx) =>
        tx
          .select()
          .from(category)
          .where(
            and(
              isNotNull(category.pendingDeleteAt),
              lte(category.pendingDeleteAt, now),
            ),
          )
          .orderBy(
            asc(category.ownerId),
            asc(category.position),
            asc(category.id),
          )
          .limit(limit),
      );
      const finalizedOwnerIds = new Set<string>();
      const finalizedCategoryIds: string[] = [];

      const candidateIdsByOwner = new Map<string, string[]>();
      for (const item of candidates) {
        const ids = candidateIdsByOwner.get(item.ownerId) ?? [];
        ids.push(item.id);
        candidateIdsByOwner.set(item.ownerId, ids);
      }

      for (const [ownerId, candidateIds] of candidateIdsByOwner) {
        await database.transaction(async (tx) => {
          await lockPreference(tx, ownerId);
          const ownerCategories = await tx
            .select()
            .from(category)
            .where(eq(category.ownerId, ownerId))
            .orderBy(asc(category.position), asc(category.id))
            .for("update");
          const expiredIds = ownerCategories
            .filter(
              (item) =>
                candidateIds.includes(item.id) &&
                item.pendingDeleteAt !== null &&
                item.pendingDeleteAt <= now,
            )
            .map((item) => item.id);
          if (expiredIds.length === 0) return;

          await tx
            .update(subscription)
            .set({ categoryId: null, updatedAt: new Date() })
            .where(
              and(
                eq(subscription.ownerId, ownerId),
                inArray(subscription.categoryId, expiredIds),
              ),
            );
          await tx
            .delete(category)
            .where(
              and(
                eq(category.ownerId, ownerId),
                inArray(category.id, expiredIds),
              ),
            );

          const remaining = ownerCategories.filter(
            (item) =>
              item.pendingDeleteAt === null && !expiredIds.includes(item.id),
          );
          if (remaining.length > 0) {
            const temporaryOffset =
              ownerCategories.reduce(
                (max, item) => Math.max(max, item.position),
                0,
              ) +
              ownerCategories.length +
              1;
            await tx
              .update(category)
              .set({ position: sql`${category.position} + ${temporaryOffset}` })
              .where(eq(category.ownerId, ownerId));
            for (const [position, item] of remaining.entries()) {
              await tx
                .update(category)
                .set({ position, updatedAt: new Date() })
                .where(
                  and(eq(category.ownerId, ownerId), eq(category.id, item.id)),
                );
            }
          }
          await incrementRevision(tx, ownerId);
          finalizedOwnerIds.add(ownerId);
          finalizedCategoryIds.push(...expiredIds);
        });
      }

      return {
        finalizedOwnerIds: [...finalizedOwnerIds],
        finalizedCategoryIds,
        ownerCount: finalizedOwnerIds.size,
        categoryCount: finalizedCategoryIds.length,
      };
    },
  };
}

async function lockPreference(tx: Transaction, ownerId: string) {
  await tx
    .insert(userPreference)
    .values({ ownerId })
    .onConflictDoNothing({ target: userPreference.ownerId });
  const [preference] = await tx
    .select()
    .from(userPreference)
    .where(eq(userPreference.ownerId, ownerId))
    .for("update");
  if (!preference) throw new Error("Preference row was not found");
  return preference;
}

async function incrementRevision(tx: Transaction, ownerId: string) {
  await tx
    .update(userPreference)
    .set({
      revision: sql`${userPreference.revision} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(userPreference.ownerId, ownerId));
}

async function reindexCategories(
  tx: Transaction,
  ownerId: string,
  ownerCategories: Array<{
    id: string;
    position: number;
    pendingDeleteAt: Date | null;
  }>,
) {
  if (ownerCategories.length === 0) return;

  const temporaryOffset =
    ownerCategories.reduce((max, item) => Math.max(max, item.position), 0) +
    ownerCategories.length +
    1;
  await tx
    .update(category)
    .set({ position: sql`${category.position} + ${temporaryOffset}` })
    .where(eq(category.ownerId, ownerId));

  const active = ownerCategories.filter(
    (item) => item.pendingDeleteAt === null,
  );
  const pending = ownerCategories.filter(
    (item) => item.pendingDeleteAt !== null,
  );
  for (const [position, item] of [...active, ...pending].entries()) {
    const nextPosition = position + (pending.includes(item) ? 1 : 0);
    await tx
      .update(category)
      .set({ position: nextPosition, updatedAt: new Date() })
      .where(and(eq(category.ownerId, ownerId), eq(category.id, item.id)));
  }
}
