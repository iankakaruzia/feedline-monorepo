import { categoryRepository, db } from "@feedline-monorepo/db";
import {
  category,
  userPreference,
} from "@feedline-monorepo/db/schema/data-model";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { protectedProcedure, router } from "../index";
import {
  assertCompleteCategoryOrder,
  buildPreferenceSnapshot,
  categoryIdMutationSchema,
  createCategorySchema,
  normalizeCategoryName,
  type PreferenceCategory,
  PreferenceConflictError,
  type PreferenceSnapshot,
  preferencePatchSchema,
  renameCategorySchema,
  reorderCategoriesSchema,
} from "../preferences";

const CATEGORY_FINALIZATION_LIMIT = 100;
const CATEGORY_UNDO_WINDOW_MS = 30_000;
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
  await categoryRepository.finalizeExpired(
    CATEGORY_FINALIZATION_LIMIT,
    new Date(),
  );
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

function badRequest(error: unknown): never {
  if (error instanceof TRPCError) throw error;
  let cause: unknown = error;
  while (cause && typeof cause === "object") {
    if ("code" in cause && cause.code === "23505") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "A category with that name already exists",
      });
    }
    cause = "cause" in cause ? cause.cause : null;
  }
  if (
    error instanceof Error &&
    (error.message === "Category not found" ||
      error.message === "Category not found or delete window expired")
  ) {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
  }
  if (error instanceof Error) throw error;
  throw new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "Category mutation failed",
    cause: error,
  });
}

export const preferencesRouter = router({
  get: protectedProcedure.query(({ ctx }) => readSnapshot(ctx.ownerId)),

  createCategory: protectedProcedure
    .input(createCategorySchema)
    .mutation(async ({ ctx, input }) => {
      await categoryRepository.finalizeExpired(
        CATEGORY_FINALIZATION_LIMIT,
        new Date(),
      );
      try {
        const normalized = normalizeCategoryName(input.name);
        const result = await mutateCategory(
          ctx.ownerId,
          input.revision,
          async (tx) => {
            const [positionRow] = await tx
              .select({
                maxPosition: sql<number>`coalesce(max(${category.position}), -1)`,
              })
              .from(category)
              .where(eq(category.ownerId, ctx.ownerId));
            const [saved] = await tx
              .insert(category)
              .values({
                ownerId: ctx.ownerId,
                name: normalized.name,
                normalizedName: normalized.normalizedName,
                position: Number(positionRow?.maxPosition ?? -1) + 1,
              })
              .returning();
            if (!saved) throw new Error("Category insert returned no category");
            return saved;
          },
        );
        return result.snapshot;
      } catch (error) {
        return badRequest(error);
      }
    }),

  renameCategory: protectedProcedure
    .input(renameCategorySchema)
    .mutation(async ({ ctx, input }) => {
      await categoryRepository.finalizeExpired(
        CATEGORY_FINALIZATION_LIMIT,
        new Date(),
      );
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
            return saved;
          },
        );
        const saved = result.value;
        if (!saved) throw new Error("Category not found");
        return result.snapshot;
      } catch (error) {
        return badRequest(error);
      }
    }),

  requestDeleteCategory: protectedProcedure
    .input(categoryIdMutationSchema)
    .mutation(async ({ ctx, input }) => {
      await categoryRepository.finalizeExpired(
        CATEGORY_FINALIZATION_LIMIT,
        new Date(),
      );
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
            return saved;
          },
        );
        const saved = result.value;
        if (!saved) throw new Error("Category not found");
        return { snapshot: result.snapshot, undoUntil };
      } catch (error) {
        return badRequest(error);
      }
    }),

  undoDeleteCategory: protectedProcedure
    .input(categoryIdMutationSchema)
    .mutation(async ({ ctx, input }) => {
      await categoryRepository.finalizeExpired(
        CATEGORY_FINALIZATION_LIMIT,
        new Date(),
      );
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
                  isNotNull(category.pendingDeleteAt),
                ),
              )
              .returning();
            return saved;
          },
        );
        const saved = result.value;
        if (!saved)
          throw new Error("Category not found or delete window expired");
        return result.snapshot;
      } catch (error) {
        return badRequest(error);
      }
    }),

  update: protectedProcedure
    .input(preferencePatchSchema)
    .mutation(async ({ ctx, input }) => {
      await categoryRepository.finalizeExpired(
        CATEGORY_FINALIZATION_LIMIT,
        new Date(),
      );
      return db.transaction(async (tx) => {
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

        await tx
          .update(userPreference)
          .set({
            ...(input.layout ? { layout: input.layout } : {}),
            ...(input.refreshInterval !== undefined
              ? { refreshInterval: input.refreshInterval }
              : {}),
            ...(input.timezone ? { timezone: input.timezone } : {}),
            revision: sql`${userPreference.revision} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(userPreference.ownerId, ctx.ownerId));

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
    }),

  reorderCategories: protectedProcedure
    .input(reorderCategoriesSchema)
    .mutation(async ({ ctx, input }) => {
      await categoryRepository.finalizeExpired(
        CATEGORY_FINALIZATION_LIMIT,
        new Date(),
      );
      return db.transaction(async (tx) => {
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
              error instanceof Error ? error.message : "Invalid category order",
          });
        }

        if (categories.length > 0) {
          const temporaryOffset =
            categories.reduce(
              (maximum, item) => Math.max(maximum, item.position),
              0,
            ) +
            categories.length +
            1;
          await tx
            .update(category)
            .set({ position: sql`${category.position} + ${temporaryOffset}` })
            .where(
              and(
                eq(category.ownerId, ctx.ownerId),
                isNull(category.pendingDeleteAt),
              ),
            );

          const positions = sql.join(
            input.orderedCategoryIds.map(
              (categoryId, position) =>
                sql`WHEN ${category.id} = ${categoryId} THEN ${position}`,
            ),
            sql.raw(" "),
          );
          await tx
            .update(category)
            .set({
              position: sql`CASE ${positions} ELSE ${category.position} END`,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(category.ownerId, ctx.ownerId),
                inArray(category.id, input.orderedCategoryIds),
              ),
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
    }),
});
