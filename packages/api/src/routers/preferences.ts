import {
  categoryRepository,
  db,
  refreshRepository,
  reindexCategories,
} from "@feedline-monorepo/db";
import {
  category,
  userPreference,
} from "@feedline-monorepo/db/schema/data-model";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { categoryMutationError } from "../category-errors";
import {
  guestReadOnlyError,
  protectedProcedure,
  registeredProcedure,
  router,
} from "../index";
import {
  assertCompleteCategoryOrder,
  buildPreferenceSnapshot,
  categoryIdMutationSchema,
  createCategorySchema,
  isGuestWritablePreferencePatch,
  normalizeCategoryName,
  type PreferenceCategory,
  PreferenceConflictError,
  type PreferenceSnapshot,
  preferencePatchSchema,
  renameCategorySchema,
  reorderCategoriesSchema,
} from "../preferences";

const CATEGORY_FINALIZATION_LIMIT = 100;
const CATEGORY_UNDO_WINDOW_MS = 10 * 60 * 1000;
type Transaction = Parameters<typeof db.transaction>[0] extends (
  tx: infer InnerTransaction,
) => unknown
  ? InnerTransaction
  : never;

function conflict(snapshot: PreferenceSnapshot): never {
  throw new TRPCError({
    code: "CONFLICT",
    message:
      "Preferences changed elsewhere. Review the latest values and try again.",
    cause: new PreferenceConflictError(snapshot),
  });
}

async function readSnapshot(ownerId: string) {
  await finalizeExpiredCategories();
  const [preference] = await db
    .select()
    .from(userPreference)
    .where(eq(userPreference.ownerId, ownerId));
  const categories = await db
    .select({
      id: category.id,
      name: category.name,
      position: category.position,
    })
    .from(category)
    .where(and(eq(category.ownerId, ownerId), isNull(category.pendingDeleteAt)))
    .orderBy(asc(category.position), asc(category.id));

  return buildPreferenceSnapshot(preference ?? null, categories);
}

async function readSnapshotInTransaction(tx: Transaction, ownerId: string) {
  const [preference] = await tx
    .select()
    .from(userPreference)
    .where(eq(userPreference.ownerId, ownerId));
  const categories = await tx
    .select({
      id: category.id,
      name: category.name,
      position: category.position,
    })
    .from(category)
    .where(and(eq(category.ownerId, ownerId), isNull(category.pendingDeleteAt)))
    .orderBy(asc(category.position), asc(category.id));
  return buildPreferenceSnapshot(preference ?? null, categories);
}

async function mutateCategory<T>(
  ownerId: string,
  revision: number,
  mutation: (tx: Transaction) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    await tx
      .insert(userPreference)
      .values({ ownerId })
      .onConflictDoNothing({ target: userPreference.ownerId });
    const [preference] = await tx
      .select()
      .from(userPreference)
      .where(eq(userPreference.ownerId, ownerId))
      .for("update");
    if (!preference || preference.revision !== revision) {
      return conflict(await readSnapshotInTransaction(tx, ownerId));
    }

    const value = await mutation(tx);
    await tx
      .update(userPreference)
      .set({
        revision: sql`${userPreference.revision} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(userPreference.ownerId, ownerId));
    return { value, snapshot: await readSnapshotInTransaction(tx, ownerId) };
  });
}

export async function finalizeExpiredCategories() {
  try {
    return await categoryRepository.finalizeExpired(
      CATEGORY_FINALIZATION_LIMIT,
      new Date(),
    );
  } catch (error) {
    console.error(
      "Category finalization failed",
      error instanceof Error ? error.name : "unknown error",
    );
    return null;
  }
}

export const preferencesRouter = router({
  get: protectedProcedure.query(({ ctx }) => readSnapshot(ctx.ownerId)),

  // Onboarding completion only ever moves from null to a timestamp, so two tabs
  // racing agree on the outcome. That is why it skips the revision protocol the
  // category and preference mutations use, and why it never bumps the revision:
  // a client cache holding the old snapshot is not wrong about anything else.
  completeOnboarding: registeredProcedure.mutation(async ({ ctx }) => {
    await db
      .insert(userPreference)
      .values({ ownerId: ctx.ownerId, onboardingCompletedAt: new Date() })
      .onConflictDoUpdate({
        target: userPreference.ownerId,
        set: { onboardingCompletedAt: new Date() },
        setWhere: isNull(userPreference.onboardingCompletedAt),
      });
    return readSnapshot(ctx.ownerId);
  }),

  createCategory: registeredProcedure
    .input(createCategorySchema)
    .mutation(async ({ ctx, input }) => {
      await finalizeExpiredCategories();
      try {
        const normalized = normalizeCategoryName(input.name);
        const result = await mutateCategory(
          ctx.ownerId,
          input.revision,
          async (tx) => {
            const ownerCategories = await tx
              .select({
                id: category.id,
                position: category.position,
                pendingDeleteAt: category.pendingDeleteAt,
              })
              .from(category)
              .where(eq(category.ownerId, ctx.ownerId))
              .orderBy(asc(category.position), asc(category.id))
              .for("update");
            const activeCount = ownerCategories.filter(
              (item) => item.pendingDeleteAt === null,
            ).length;
            await reindexCategories(
              tx,
              ctx.ownerId,
              ownerCategories,
              undefined,
              1,
            );
            const [saved] = await tx
              .insert(category)
              .values({
                ownerId: ctx.ownerId,
                name: normalized.name,
                normalizedName: normalized.normalizedName,
                position: activeCount,
              })
              .returning();
            if (!saved) throw new Error("Category insert returned no category");
            return saved;
          },
        );
        return result.snapshot;
      } catch (error) {
        return categoryMutationError(error);
      }
    }),

  renameCategory: registeredProcedure
    .input(renameCategorySchema)
    .mutation(async ({ ctx, input }) => {
      await finalizeExpiredCategories();
      try {
        const normalized = normalizeCategoryName(input.name);
        const result = await mutateCategory(
          ctx.ownerId,
          input.revision,
          async (tx) => {
            const [saved] = await tx
              .update(category)
              .set({
                name: normalized.name,
                normalizedName: normalized.normalizedName,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(category.ownerId, ctx.ownerId),
                  eq(category.id, input.categoryId),
                  isNull(category.pendingDeleteAt),
                ),
              )
              .returning();
            if (!saved) throw new Error("Category not found");
            return saved;
          },
        );
        return result.snapshot;
      } catch (error) {
        return categoryMutationError(error);
      }
    }),

  requestDeleteCategory: registeredProcedure
    .input(categoryIdMutationSchema)
    .mutation(async ({ ctx, input }) => {
      await finalizeExpiredCategories();
      try {
        const undoUntil = new Date(Date.now() + CATEGORY_UNDO_WINDOW_MS);
        const result = await mutateCategory(
          ctx.ownerId,
          input.revision,
          async (tx) => {
            const [saved] = await tx
              .update(category)
              .set({ pendingDeleteAt: undoUntil, updatedAt: new Date() })
              .where(
                and(
                  eq(category.ownerId, ctx.ownerId),
                  eq(category.id, input.categoryId),
                  isNull(category.pendingDeleteAt),
                ),
              )
              .returning();
            if (!saved) throw new Error("Category not found");
            return saved;
          },
        );
        return { snapshot: result.snapshot, undoUntil };
      } catch (error) {
        return categoryMutationError(error);
      }
    }),

  undoDeleteCategory: registeredProcedure
    .input(categoryIdMutationSchema)
    .mutation(async ({ ctx, input }) => {
      await finalizeExpiredCategories();
      try {
        const result = await mutateCategory(
          ctx.ownerId,
          input.revision,
          async (tx) => {
            const [saved] = await tx
              .update(category)
              .set({ pendingDeleteAt: null, updatedAt: new Date() })
              .where(
                and(
                  eq(category.ownerId, ctx.ownerId),
                  eq(category.id, input.categoryId),
                  and(
                    isNotNull(category.pendingDeleteAt),
                    gt(category.pendingDeleteAt, new Date()),
                  ),
                ),
              )
              .returning();
            if (!saved)
              throw new Error("Category not found or delete window expired");
            return saved;
          },
        );
        return result.snapshot;
      } catch (error) {
        return categoryMutationError(error);
      }
    }),

  update: protectedProcedure
    .input(preferencePatchSchema)
    .mutation(async ({ ctx, input }) => {
      if (ctx.isGuest && !isGuestWritablePreferencePatch(input)) {
        throw guestReadOnlyError();
      }
      await finalizeExpiredCategories();
      try {
        return await db.transaction(async (tx) => {
          await tx
            .insert(userPreference)
            .values({ ownerId: ctx.ownerId })
            .onConflictDoNothing({ target: userPreference.ownerId });

          const [preference] = await tx
            .select()
            .from(userPreference)
            .where(eq(userPreference.ownerId, ctx.ownerId))
            .for("update");
          if (!preference || preference.revision !== input.revision) {
            const categories = await tx
              .select({
                id: category.id,
                name: category.name,
                position: category.position,
              })
              .from(category)
              .where(
                and(
                  eq(category.ownerId, ctx.ownerId),
                  isNull(category.pendingDeleteAt),
                ),
              )
              .orderBy(asc(category.position), asc(category.id));
            return conflict(
              buildPreferenceSnapshot(preference ?? null, categories),
            );
          }

          const now = new Date();
          await tx
            .update(userPreference)
            .set({
              ...(input.layout ? { layout: input.layout } : {}),
              ...(input.refreshInterval !== undefined
                ? { refreshInterval: input.refreshInterval }
                : {}),
              ...(input.timezone ? { timezone: input.timezone } : {}),
              revision: sql`${userPreference.revision} + 1`,
              updatedAt: now,
            })
            .where(eq(userPreference.ownerId, ctx.ownerId));

          // Feeds already carry a due time computed from the old cadence.
          // Without this, a reader who switches to every 15 minutes waits out
          // the old interval once before the new one takes effect.
          if (input.refreshInterval !== undefined) {
            await refreshRepository.rescheduleOwnerFeeds(
              { ownerId: ctx.ownerId, now },
              tx,
            );
          }

          const [updated] = await tx
            .select()
            .from(userPreference)
            .where(eq(userPreference.ownerId, ctx.ownerId));
          const categories = await tx
            .select({
              id: category.id,
              name: category.name,
              position: category.position,
            })
            .from(category)
            .where(
              and(
                eq(category.ownerId, ctx.ownerId),
                isNull(category.pendingDeleteAt),
              ),
            )
            .orderBy(asc(category.position), asc(category.id));

          return buildPreferenceSnapshot(updated ?? null, categories);
        });
      } catch (error) {
        return categoryMutationError(error);
      }
    }),

  reorderCategories: registeredProcedure
    .input(reorderCategoriesSchema)
    .mutation(async ({ ctx, input }) => {
      await finalizeExpiredCategories();
      try {
        return await db.transaction(async (tx) => {
          await tx
            .insert(userPreference)
            .values({ ownerId: ctx.ownerId })
            .onConflictDoNothing({ target: userPreference.ownerId });

          const [preference] = await tx
            .select()
            .from(userPreference)
            .where(eq(userPreference.ownerId, ctx.ownerId))
            .for("update");
          const categories = await tx
            .select({
              id: category.id,
              name: category.name,
              position: category.position,
            })
            .from(category)
            .where(
              and(
                eq(category.ownerId, ctx.ownerId),
                isNull(category.pendingDeleteAt),
              ),
            )
            .orderBy(asc(category.position), asc(category.id));

          if (!preference || preference.revision !== input.revision) {
            return conflict(
              buildPreferenceSnapshot(preference ?? null, categories),
            );
          }

          try {
            assertCompleteCategoryOrder(categories, input.orderedCategoryIds);
          } catch (error) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                error instanceof Error
                  ? error.message
                  : "Invalid category order",
            });
          }

          if (categories.length > 0) {
            const allCategories = await tx
              .select({
                id: category.id,
                position: category.position,
                pendingDeleteAt: category.pendingDeleteAt,
              })
              .from(category)
              .where(eq(category.ownerId, ctx.ownerId))
              .orderBy(asc(category.position), asc(category.id))
              .for("update");
            await reindexCategories(
              tx,
              ctx.ownerId,
              allCategories,
              input.orderedCategoryIds,
            );
          }

          await tx
            .update(userPreference)
            .set({
              revision: sql`${userPreference.revision} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(userPreference.ownerId, ctx.ownerId));

          const [updated] = await tx
            .select()
            .from(userPreference)
            .where(eq(userPreference.ownerId, ctx.ownerId));

          const updatedCategories: PreferenceCategory[] =
            input.orderedCategoryIds.map((id, position) => {
              const existing = categories.find((item) => item.id === id);
              return { id, name: existing?.name ?? "", position };
            });

          return buildPreferenceSnapshot(updated ?? null, updatedCategories);
        });
      } catch (error) {
        return categoryMutationError(error);
      }
    }),
});
