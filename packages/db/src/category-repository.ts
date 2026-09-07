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
export type Transaction = Parameters<Database["transaction"]>[0] extends (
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

/** Matches the `name` bound in the API's create-category schema. */
export const CATEGORY_NAME_MAX_LENGTH = 80;

/**
 * Normalizes a category name arriving from an imported file, where the label
 * is free text rather than a validated field. Callers that resolve a name to
 * an id and callers that look the result up again must both go through this,
 * or an over-long name is stored under a truncated key and found under none.
 * Returns null when nothing is left after trimming.
 */
export function normalizeImportedCategoryName(
  value: string,
): { name: string; normalizedName: string } | null {
  const name = value.trim().slice(0, CATEGORY_NAME_MAX_LENGTH);
  return name ? { name, normalizedName: name.toLowerCase() } : null;
}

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
        await reindexCategories(tx, ownerId, ownerCategories, undefined, 1);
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

    /**
     * Resolves each requested category name to an id, creating the ones this
     * owner does not have yet. Used by OPML import, where a file names its
     * categories rather than referencing ids.
     *
     * Matching is by normalized name and includes a category awaiting
     * deletion, because the owner/name unique index does not exempt those, so
     * the name cannot simply be recreated beside it. Such a match is restored
     * instead of returned as-is: filing imported feeds into a row that
     * finalizeExpired is about to delete would empty them again a moment
     * later, and the FK's ON DELETE SET NULL makes that silent. Naming a
     * category in an import is a clear intent to have it.
     *
     * The revision only moves when something is actually created or restored,
     * so a re-import stays a no-op for the client's cache.
     */
    resolveCategoriesByName(input: { ownerId: string; names: string[] }) {
      const requested = new Map<string, string>();
      for (const rawName of input.names) {
        const normalized = normalizeImportedCategoryName(rawName);
        if (!normalized) continue;
        if (!requested.has(normalized.normalizedName)) {
          requested.set(normalized.normalizedName, normalized.name);
        }
      }
      if (requested.size === 0) {
        return Promise.resolve({
          categoryIdsByName: {} as Record<string, string>,
        });
      }

      return database.transaction(async (tx) => {
        await lockPreference(tx, input.ownerId);
        const ownerCategories = await tx
          .select({
            id: category.id,
            normalizedName: category.normalizedName,
            position: category.position,
            pendingDeleteAt: category.pendingDeleteAt,
          })
          .from(category)
          .where(eq(category.ownerId, input.ownerId))
          .orderBy(asc(category.position), asc(category.id))
          .for("update");

        const categoryIdsByName: Record<string, string> = {};
        const missing: Array<[string, string]> = [];
        const restoring: string[] = [];
        for (const [normalizedName, name] of requested) {
          const existing = ownerCategories.find(
            (item) => item.normalizedName === normalizedName,
          );
          if (!existing) {
            missing.push([normalizedName, name]);
            continue;
          }
          categoryIdsByName[normalizedName] = existing.id;
          if (existing.pendingDeleteAt !== null) restoring.push(existing.id);
        }
        if (missing.length === 0 && restoring.length === 0) {
          return { categoryIdsByName };
        }

        if (restoring.length > 0) {
          await tx
            .update(category)
            .set({ pendingDeleteAt: null, updatedAt: new Date() })
            .where(
              and(
                eq(category.ownerId, input.ownerId),
                inArray(category.id, restoring),
              ),
            );
          // Reindexing reads this list, not the table, so a restored category
          // has to count as active here to be given an active position.
          for (const item of ownerCategories) {
            if (restoring.includes(item.id)) item.pendingDeleteAt = null;
          }
        }

        const activeCount = ownerCategories.filter(
          (item) => item.pendingDeleteAt === null,
        ).length;
        await reindexCategories(
          tx,
          input.ownerId,
          ownerCategories,
          undefined,
          missing.length,
        );
        if (missing.length > 0) {
          const saved = await tx
            .insert(category)
            .values(
              missing.map(([normalizedName, name], offset) => ({
                ownerId: input.ownerId,
                name,
                normalizedName,
                position: activeCount + offset,
              })),
            )
            .returning({
              id: category.id,
              normalizedName: category.normalizedName,
            });
          for (const row of saved) {
            categoryIdsByName[row.normalizedName] = row.id;
          }
        }
        await incrementRevision(tx, input.ownerId);
        return { categoryIdsByName };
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
            (item) => !expiredIds.includes(item.id),
          );
          if (remaining.length > 0) {
            await reindexCategories(tx, ownerId, remaining);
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

export async function reindexCategories(
  tx: Transaction,
  ownerId: string,
  ownerCategories: Array<{
    id: string;
    position: number;
    pendingDeleteAt: Date | null;
  }>,
  orderedActiveIds?: string[],
  pendingOffset = 0,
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
  const activeById = new Map(active.map((item) => [item.id, item]));
  const orderedActive = orderedActiveIds
    ? orderedActiveIds
        .map((id) => activeById.get(id))
        .filter((item): item is (typeof active)[number] => item !== undefined)
    : active;
  for (const [position, item] of [...orderedActive, ...pending].entries()) {
    const nextPosition =
      position + (pending.includes(item) ? pendingOffset : 0);
    await tx
      .update(category)
      .set({ position: nextPosition, updatedAt: new Date() })
      .where(and(eq(category.ownerId, ownerId), eq(category.id, item.id)));
  }
}
