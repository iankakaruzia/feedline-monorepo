import { db } from "@feedline-monorepo/db";
import {
  category,
  userPreference,
} from "@feedline-monorepo/db/schema/data-model";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, router } from "../index";
import {
  assertCompleteCategoryOrder,
  buildPreferenceSnapshot,
  type PreferenceCategory,
  PreferenceConflictError,
  type PreferenceSnapshot,
  preferencePatchSchema,
} from "../preferences";

const reorderCategoriesSchema = z.object({
  revision: z.number().int().nonnegative(),
  orderedCategoryIds: z.array(z.string().uuid()),
});

function conflict(snapshot: PreferenceSnapshot): never {
  throw new TRPCError({
    code: "CONFLICT",
    message:
      "Preferences changed elsewhere. Review the latest values and try again.",
    cause: new PreferenceConflictError(snapshot),
  });
}

async function readSnapshot(ownerId: string) {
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
    .where(eq(category.ownerId, ownerId))
    .orderBy(asc(category.position), asc(category.id));

  return buildPreferenceSnapshot(preference ?? null, categories);
}

export const preferencesRouter = router({
  get: protectedProcedure.query(({ ctx }) => readSnapshot(ctx.ownerId)),

  update: protectedProcedure
    .input(preferencePatchSchema)
    .mutation(async ({ ctx, input }) => {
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
            .where(eq(category.ownerId, ctx.ownerId))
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
          .where(eq(category.ownerId, ctx.ownerId))
          .orderBy(asc(category.position), asc(category.id));

        return buildPreferenceSnapshot(updated ?? null, categories);
      });
    }),

  reorderCategories: protectedProcedure
    .input(reorderCategoriesSchema)
    .mutation(async ({ ctx, input }) => {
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
          .where(eq(category.ownerId, ctx.ownerId))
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
            .where(eq(category.ownerId, ctx.ownerId));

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
