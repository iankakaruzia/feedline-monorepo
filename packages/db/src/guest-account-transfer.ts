import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type * as schema from "./schema";
import {
  bookmark,
  category,
  itemReadState,
  readingActivity,
  subscription,
  user,
  userPreference,
} from "./schema";

export type GuestAccountTransferInput = {
  guestOwnerId: string;
  targetOwnerId: string;
};

export type GuestTransferStep =
  | "categories"
  | "subscriptions"
  | "read-state"
  | "bookmarks"
  | "activity"
  | "preferences";

export type GuestAccountTransferService = {
  transfer(input: GuestAccountTransferInput): Promise<void>;
};

type Database = NodePgDatabase<typeof schema>;

type CategoryTransferValue = {
  id: string;
  normalizedName: string;
  position: number;
};

export function assertDistinctOwners(input: GuestAccountTransferInput) {
  if (input.guestOwnerId === input.targetOwnerId) {
    throw new Error("Guest and target owners must be different");
  }
}

export function planCategoryTransfer(
  guestCategories: CategoryTransferValue[],
  targetCategories: CategoryTransferValue[],
) {
  const orderedGuest = [...guestCategories].sort(
    (left, right) =>
      left.position - right.position || left.id.localeCompare(right.id),
  );
  const targetByNormalizedName = new Map(
    targetCategories.map((item) => [item.normalizedName, item]),
  );
  const categoryIdMap = new Map<string, string>();
  const collidingGuestCategoryIds: string[] = [];
  const moves: Array<{ categoryId: string; position: number }> = [];
  let nextPosition =
    targetCategories.reduce(
      (maximum, item) => Math.max(maximum, item.position),
      -1,
    ) + 1;

  for (const guestCategory of orderedGuest) {
    const targetCategory = targetByNormalizedName.get(
      guestCategory.normalizedName,
    );
    if (targetCategory) {
      categoryIdMap.set(guestCategory.id, targetCategory.id);
      collidingGuestCategoryIds.push(guestCategory.id);
      continue;
    }

    categoryIdMap.set(guestCategory.id, guestCategory.id);
    moves.push({ categoryId: guestCategory.id, position: nextPosition });
    nextPosition += 1;
  }

  return { categoryIdMap, collidingGuestCategoryIds, moves };
}

type SubscriptionMergeValue = {
  categoryId: string | null;
  customTitle: string | null;
  refreshInterval: number;
};

export function mergeSubscriptionValues(
  target: SubscriptionMergeValue,
  guest: SubscriptionMergeValue,
): SubscriptionMergeValue {
  return {
    categoryId: guest.categoryId ?? target.categoryId,
    customTitle: guest.customTitle ?? target.customTitle,
    refreshInterval: guestRefreshIntervalWins(
      target.refreshInterval,
      guest.refreshInterval,
    )
      ? guest.refreshInterval
      : target.refreshInterval,
  };
}

function guestRefreshIntervalWins(target: number, guest: number) {
  return guest !== 0 && (target === 0 || guest < target);
}

type ReadStateMergeValue = {
  isRead: boolean;
  readAt: Date | null;
  updatedAt: Date;
};

export function mergeReadStateValues(
  target: ReadStateMergeValue,
  guest: ReadStateMergeValue,
): ReadStateMergeValue {
  return {
    isRead: target.isRead || guest.isRead,
    readAt: latestDate(target.readAt, guest.readAt),
    updatedAt:
      target.updatedAt >= guest.updatedAt ? target.updatedAt : guest.updatedAt,
  };
}

function latestDate(left: Date | null, right: Date | null) {
  if (left === null) return right;
  if (right === null) return left;
  return left >= right ? left : right;
}

type UserPreferenceValue = {
  layout: string;
  refreshInterval: number;
  timezone: string;
  revision: number;
};

export function isDefaultUserPreference(value: UserPreferenceValue) {
  return (
    value.layout === "standard" &&
    value.refreshInterval === 1800 &&
    value.timezone === "UTC" &&
    value.revision === 0
  );
}

export function createGuestAccountTransferService(
  database: Database,
  options?: {
    afterStep?: (step: GuestTransferStep) => void | Promise<void>;
  },
): GuestAccountTransferService {
  const afterStep = options?.afterStep ?? (() => undefined);

  return {
    async transfer(input) {
      assertDistinctOwners(input);
      const { guestOwnerId, targetOwnerId } = input;
      const ownerIds = [guestOwnerId, targetOwnerId].sort();

      await database.transaction(async (tx) => {
        for (const ownerId of ownerIds) {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`,
          );
        }

        const lockedUsers = await tx
          .select({ id: user.id })
          .from(user)
          .where(inArray(user.id, ownerIds))
          .orderBy(asc(user.id))
          .for("update");
        if (lockedUsers.length !== 2) {
          throw new Error("Guest and target owners must both exist");
        }

        const lockedCategories = await tx
          .select()
          .from(category)
          .where(inArray(category.ownerId, ownerIds))
          .orderBy(
            asc(category.ownerId),
            asc(category.position),
            asc(category.id),
          )
          .for("update");
        const lockedSubscriptions = await tx
          .select()
          .from(subscription)
          .where(inArray(subscription.ownerId, ownerIds))
          .orderBy(
            asc(subscription.ownerId),
            asc(subscription.feedId),
            asc(subscription.id),
          )
          .for("update");
        const lockedReadStates = await tx
          .select()
          .from(itemReadState)
          .where(inArray(itemReadState.ownerId, ownerIds))
          .orderBy(asc(itemReadState.ownerId), asc(itemReadState.itemId))
          .for("update");
        await tx
          .select()
          .from(bookmark)
          .where(inArray(bookmark.ownerId, ownerIds))
          .orderBy(asc(bookmark.ownerId), asc(bookmark.itemId))
          .for("update");
        const lockedActivities = await tx
          .select()
          .from(readingActivity)
          .where(inArray(readingActivity.ownerId, ownerIds))
          .orderBy(
            asc(readingActivity.ownerId),
            asc(readingActivity.idempotencyKey),
            asc(readingActivity.id),
          )
          .for("update");
        const lockedPreferences = await tx
          .select()
          .from(userPreference)
          .where(inArray(userPreference.ownerId, ownerIds))
          .orderBy(asc(userPreference.ownerId))
          .for("update");

        const guestCategories = lockedCategories.filter(
          (item) => item.ownerId === guestOwnerId,
        );
        const targetCategories = lockedCategories.filter(
          (item) => item.ownerId === targetOwnerId,
        );
        const categoryPlan = planCategoryTransfer(
          guestCategories,
          targetCategories,
        );

        await tx
          .update(subscription)
          .set({ categoryId: null })
          .where(eq(subscription.ownerId, guestOwnerId));
        await tx
          .update(readingActivity)
          .set({ categoryId: null })
          .where(eq(readingActivity.ownerId, guestOwnerId));

        for (const move of categoryPlan.moves) {
          await tx
            .update(category)
            .set({
              ownerId: targetOwnerId,
              position: move.position,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(category.ownerId, guestOwnerId),
                eq(category.id, move.categoryId),
              ),
            );
        }
        if (categoryPlan.collidingGuestCategoryIds.length > 0) {
          await tx
            .delete(category)
            .where(
              and(
                eq(category.ownerId, guestOwnerId),
                inArray(category.id, categoryPlan.collidingGuestCategoryIds),
              ),
            );
        }
        await afterStep("categories");

        const targetSubscriptionsByFeed = new Map(
          lockedSubscriptions
            .filter((item) => item.ownerId === targetOwnerId)
            .map((item) => [item.feedId, item]),
        );
        for (const guestSubscription of lockedSubscriptions.filter(
          (item) => item.ownerId === guestOwnerId,
        )) {
          const mappedCategoryId =
            guestSubscription.categoryId === null
              ? null
              : (categoryPlan.categoryIdMap.get(guestSubscription.categoryId) ??
                null);
          const targetSubscription = targetSubscriptionsByFeed.get(
            guestSubscription.feedId,
          );
          if (targetSubscription) {
            const merged = mergeSubscriptionValues(targetSubscription, {
              ...guestSubscription,
              categoryId: mappedCategoryId,
            });
            await tx
              .update(subscription)
              .set({ ...merged, updatedAt: new Date() })
              .where(eq(subscription.id, targetSubscription.id));
            await tx
              .delete(subscription)
              .where(eq(subscription.id, guestSubscription.id));
          } else {
            await tx
              .update(subscription)
              .set({
                ownerId: targetOwnerId,
                categoryId: mappedCategoryId,
                updatedAt: new Date(),
              })
              .where(eq(subscription.id, guestSubscription.id));
          }
        }
        await afterStep("subscriptions");

        const targetReadStatesByItem = new Map(
          lockedReadStates
            .filter((item) => item.ownerId === targetOwnerId)
            .map((item) => [item.itemId, item]),
        );
        for (const guestReadState of lockedReadStates.filter(
          (item) => item.ownerId === guestOwnerId,
        )) {
          const targetReadState = targetReadStatesByItem.get(
            guestReadState.itemId,
          );
          if (targetReadState) {
            const merged = mergeReadStateValues(
              targetReadState,
              guestReadState,
            );
            const operationId =
              targetReadState.updatedAt >= guestReadState.updatedAt
                ? targetReadState.operationId
                : guestReadState.operationId;
            await tx
              .update(itemReadState)
              .set({ ...merged, operationId })
              .where(
                and(
                  eq(itemReadState.ownerId, targetOwnerId),
                  eq(itemReadState.itemId, targetReadState.itemId),
                ),
              );
            await tx
              .delete(itemReadState)
              .where(
                and(
                  eq(itemReadState.ownerId, guestOwnerId),
                  eq(itemReadState.itemId, guestReadState.itemId),
                ),
              );
          } else {
            await tx
              .update(itemReadState)
              .set({ ownerId: targetOwnerId })
              .where(
                and(
                  eq(itemReadState.ownerId, guestOwnerId),
                  eq(itemReadState.itemId, guestReadState.itemId),
                ),
              );
          }
        }
        await afterStep("read-state");

        await tx.execute(sql`
          INSERT INTO bookmark (owner_id, item_id, created_at)
          SELECT ${targetOwnerId}, item_id, created_at
          FROM bookmark
          WHERE owner_id = ${guestOwnerId}
          ON CONFLICT (owner_id, item_id) DO NOTHING
        `);
        await tx.delete(bookmark).where(eq(bookmark.ownerId, guestOwnerId));
        await afterStep("bookmarks");

        const targetActivityKeys = new Set(
          lockedActivities
            .filter((item) => item.ownerId === targetOwnerId)
            .map((item) => item.idempotencyKey),
        );
        const collidingActivityIds: string[] = [];
        for (const guestActivity of lockedActivities.filter(
          (item) => item.ownerId === guestOwnerId,
        )) {
          if (targetActivityKeys.has(guestActivity.idempotencyKey)) {
            collidingActivityIds.push(guestActivity.id);
            continue;
          }
          const mappedCategoryId =
            guestActivity.categoryId === null
              ? null
              : (categoryPlan.categoryIdMap.get(guestActivity.categoryId) ??
                null);
          await tx
            .update(readingActivity)
            .set({ ownerId: targetOwnerId, categoryId: mappedCategoryId })
            .where(eq(readingActivity.id, guestActivity.id));
        }
        if (collidingActivityIds.length > 0) {
          await tx
            .delete(readingActivity)
            .where(inArray(readingActivity.id, collidingActivityIds));
        }
        await afterStep("activity");

        const guestPreference = lockedPreferences.find(
          (item) => item.ownerId === guestOwnerId,
        );
        const targetPreference = lockedPreferences.find(
          (item) => item.ownerId === targetOwnerId,
        );
        if (guestPreference) {
          if (!targetPreference) {
            await tx
              .update(userPreference)
              .set({ ownerId: targetOwnerId })
              .where(eq(userPreference.ownerId, guestOwnerId));
          } else if (isDefaultUserPreference(targetPreference)) {
            await tx
              .delete(userPreference)
              .where(eq(userPreference.ownerId, targetOwnerId));
            await tx
              .update(userPreference)
              .set({ ownerId: targetOwnerId })
              .where(eq(userPreference.ownerId, guestOwnerId));
          } else {
            await tx
              .delete(userPreference)
              .where(eq(userPreference.ownerId, guestOwnerId));
          }
        }
        await afterStep("preferences");

        await tx
          .update(user)
          .set({ lastActiveAt: new Date() })
          .where(eq(user.id, targetOwnerId));
      });
    },
  };
}
