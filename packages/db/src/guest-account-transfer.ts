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
  pendingDeleteAt: Date | null;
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
  const orderedTarget = [...targetCategories].sort(
    (left, right) =>
      left.position - right.position || left.id.localeCompare(right.id),
  );
  const activeTargetByNormalizedName = new Map(
    orderedTarget
      .filter((item) => item.pendingDeleteAt === null)
      .map((item) => [item.normalizedName, item]),
  );
  const pendingTargetByNormalizedName = new Map(
    orderedTarget
      .filter((item) => item.pendingDeleteAt !== null)
      .map((item) => [item.normalizedName, item]),
  );
  const categoryIdMap = new Map<string, string>();
  const collidingGuestCategoryIds: string[] = [];
  const replacedPendingTargetCategoryIds: string[] = [];
  const moves: Array<{
    categoryId: string;
    pendingDeleteAt: Date | null;
    position: number;
  }> = [];
  const orderedActiveCategoryIds = orderedTarget
    .filter((item) => item.pendingDeleteAt === null)
    .map((item) => item.id);
  let nextPosition =
    targetCategories.reduce(
      (maximum, item) => Math.max(maximum, item.position),
      -1,
    ) + 1;

  for (const guestCategory of orderedGuest) {
    const activeTargetCategory = activeTargetByNormalizedName.get(
      guestCategory.normalizedName,
    );
    const pendingTargetCategory = pendingTargetByNormalizedName.get(
      guestCategory.normalizedName,
    );
    if (activeTargetCategory) {
      categoryIdMap.set(guestCategory.id, activeTargetCategory.id);
      collidingGuestCategoryIds.push(guestCategory.id);
      continue;
    }
    if (guestCategory.pendingDeleteAt !== null && pendingTargetCategory) {
      categoryIdMap.set(guestCategory.id, pendingTargetCategory.id);
      collidingGuestCategoryIds.push(guestCategory.id);
      continue;
    }

    categoryIdMap.set(guestCategory.id, guestCategory.id);
    if (pendingTargetCategory) {
      replacedPendingTargetCategoryIds.push(pendingTargetCategory.id);
    }
    moves.push({
      categoryId: guestCategory.id,
      pendingDeleteAt: guestCategory.pendingDeleteAt,
      position: nextPosition,
    });
    if (guestCategory.pendingDeleteAt === null) {
      orderedActiveCategoryIds.push(guestCategory.id);
    }
    nextPosition += 1;
  }

  return {
    categoryIdMap,
    collidingGuestCategoryIds,
    moves,
    orderedActiveCategoryIds,
    replacedPendingTargetCategoryIds,
  };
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
        const transactionTimestamp = new Date();
        for (const ownerId of ownerIds) {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`,
          );
        }

        const lockedUsers = await tx
          .select({ id: user.id, isAnonymous: user.isAnonymous })
          .from(user)
          .where(inArray(user.id, ownerIds))
          .orderBy(asc(user.id))
          .for("update");
        if (lockedUsers.length !== 2) {
          throw new Error("Guest and target owners must both exist");
        }
        if (
          !lockedUsers.find((owner) => owner.id === guestOwnerId)?.isAnonymous
        ) {
          throw new Error("Guest owner must be anonymous");
        }
        if (
          lockedUsers.find((owner) => owner.id === targetOwnerId)?.isAnonymous
        ) {
          throw new Error("Target owner must be registered");
        }

        const lockedPreferences: Array<typeof userPreference.$inferSelect> = [];
        for (const ownerId of ownerIds) {
          await tx
            .insert(userPreference)
            .values({ ownerId })
            .onConflictDoNothing({ target: userPreference.ownerId });
          const [lockedPreference] = await tx
            .select()
            .from(userPreference)
            .where(eq(userPreference.ownerId, ownerId))
            .for("update");
          if (!lockedPreference) {
            throw new Error("Preference row was not found");
          }
          lockedPreferences.push(lockedPreference);
        }
        const guestPreference = lockedPreferences.find(
          (item) => item.ownerId === guestOwnerId,
        );
        const targetPreference = lockedPreferences.find(
          (item) => item.ownerId === targetOwnerId,
        );
        if (!guestPreference || !targetPreference) {
          throw new Error("Guest and target preferences must both exist");
        }
        const targetPreferenceWasDefault =
          isDefaultUserPreference(targetPreference);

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
        await tx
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

        if (categoryPlan.replacedPendingTargetCategoryIds.length > 0) {
          await tx
            .delete(category)
            .where(
              and(
                eq(category.ownerId, targetOwnerId),
                inArray(
                  category.id,
                  categoryPlan.replacedPendingTargetCategoryIds,
                ),
              ),
            );
        }
        for (const move of categoryPlan.moves) {
          await tx
            .update(category)
            .set({
              ownerId: targetOwnerId,
              pendingDeleteAt: move.pendingDeleteAt,
              position: move.position,
              updatedAt: transactionTimestamp,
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
        const finalTargetCategories = await tx
          .select({
            id: category.id,
            position: category.position,
            pendingDeleteAt: category.pendingDeleteAt,
          })
          .from(category)
          .where(eq(category.ownerId, targetOwnerId))
          .orderBy(asc(category.position), asc(category.id))
          .for("update");
        if (finalTargetCategories.length > 0) {
          const temporaryOffset =
            finalTargetCategories.reduce(
              (maximum, item) => Math.max(maximum, item.position),
              0,
            ) +
            finalTargetCategories.length +
            1;
          await tx
            .update(category)
            .set({
              position: sql`${category.position} + ${temporaryOffset}`,
              updatedAt: transactionTimestamp,
            })
            .where(eq(category.ownerId, targetOwnerId));
          const activeById = new Map(
            finalTargetCategories
              .filter((item) => item.pendingDeleteAt === null)
              .map((item) => [item.id, item]),
          );
          const orderedActive = categoryPlan.orderedActiveCategoryIds
            .map((id) => activeById.get(id))
            .filter(
              (item): item is (typeof finalTargetCategories)[number] =>
                item !== undefined,
            );
          const pending = finalTargetCategories.filter(
            (item) => item.pendingDeleteAt !== null,
          );
          const positionMappings = [...orderedActive, ...pending].map(
            (item, position) => sql`(${item.id}::uuid, ${position}::integer)`,
          );
          await tx.execute(sql`
            UPDATE category AS target_category
            SET
              position = category_order.position,
              updated_at = ${transactionTimestamp}
            FROM (
              VALUES ${sql.join(positionMappings, sql`, `)}
            ) AS category_order(category_id, position)
            WHERE target_category.owner_id = ${targetOwnerId}
              AND target_category.id = category_order.category_id
          `);
        }
        await tx
          .update(userPreference)
          .set({
            revision: sql`${userPreference.revision} + 1`,
            updatedAt: transactionTimestamp,
          })
          .where(eq(userPreference.ownerId, targetOwnerId));
        await afterStep("categories");

        const targetSubscriptionsByFeed = new Map(
          lockedSubscriptions
            .filter((item) => item.ownerId === targetOwnerId)
            .map((item) => [
              item.feedId,
              categoryPlan.replacedPendingTargetCategoryIds.includes(
                item.categoryId ?? "",
              )
                ? { ...item, categoryId: null }
                : item,
            ]),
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
              .set({ ...merged, updatedAt: transactionTimestamp })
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
                updatedAt: transactionTimestamp,
              })
              .where(eq(subscription.id, guestSubscription.id));
          }
        }
        await afterStep("subscriptions");

        await tx.execute(sql`
          INSERT INTO item_read_state (
            owner_id,
            item_id,
            is_read,
            read_at,
            operation_id,
            updated_at
          )
          SELECT
            ${targetOwnerId},
            item_id,
            is_read,
            read_at,
            operation_id,
            updated_at
          FROM item_read_state
          WHERE owner_id = ${guestOwnerId}
          ON CONFLICT (owner_id, item_id) DO UPDATE SET
            is_read = item_read_state.is_read OR excluded.is_read,
            read_at = CASE
              WHEN item_read_state.read_at IS NULL THEN excluded.read_at
              WHEN excluded.read_at IS NULL THEN item_read_state.read_at
              ELSE greatest(item_read_state.read_at, excluded.read_at)
            END,
            operation_id = CASE
              WHEN excluded.updated_at > item_read_state.updated_at
                THEN excluded.operation_id
              ELSE item_read_state.operation_id
            END,
            updated_at = greatest(
              item_read_state.updated_at,
              excluded.updated_at
            )
        `);
        await tx
          .delete(itemReadState)
          .where(eq(itemReadState.ownerId, guestOwnerId));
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

        await tx.execute(sql`
          DELETE FROM reading_activity AS guest_activity
          WHERE guest_activity.owner_id = ${guestOwnerId}
            AND EXISTS (
              SELECT 1
              FROM reading_activity AS target_activity
              WHERE target_activity.owner_id = ${targetOwnerId}
                AND target_activity.idempotency_key =
                  guest_activity.idempotency_key
            )
        `);
        const activityMappings = lockedActivities
          .filter((item) => item.ownerId === guestOwnerId)
          .map((item) => {
            const targetCategoryId =
              item.categoryId === null
                ? null
                : (categoryPlan.categoryIdMap.get(item.categoryId) ?? null);
            return sql`(${item.id}::uuid, ${targetCategoryId}::uuid)`;
          });
        if (activityMappings.length > 0) {
          await tx.execute(sql`
            UPDATE reading_activity AS guest_activity
            SET
              owner_id = ${targetOwnerId},
              category_id = activity_map.target_category_id
            FROM (
              VALUES ${sql.join(activityMappings, sql`, `)}
            ) AS activity_map(activity_id, target_category_id)
            WHERE guest_activity.owner_id = ${guestOwnerId}
              AND guest_activity.id = activity_map.activity_id
          `);
        }
        await afterStep("activity");

        if (targetPreferenceWasDefault) {
          await tx
            .update(userPreference)
            .set({
              layout: guestPreference.layout,
              refreshInterval: guestPreference.refreshInterval,
              timezone: guestPreference.timezone,
              updatedAt: transactionTimestamp,
            })
            .where(eq(userPreference.ownerId, targetOwnerId));
        }
        await tx
          .delete(userPreference)
          .where(eq(userPreference.ownerId, guestOwnerId));

        await tx
          .update(user)
          .set({ lastActiveAt: transactionTimestamp })
          .where(eq(user.id, targetOwnerId));
        await afterStep("preferences");
      });
    },
  };
}
