import { z } from "zod";

export const DEFAULT_PREFERENCES = {
  layout: "comfortable",
  refreshInterval: 1800,
  timezone: "UTC",
} as const;

export const layoutSchema = z.enum(["comfortable", "compact", "split"]);
export const refreshIntervalSchema = z.union([
  z.literal(0),
  z.literal(900),
  z.literal(1800),
  z.literal(3600),
]);

export const preferencePatchSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    layout: layoutSchema.optional(),
    refreshInterval: refreshIntervalSchema.optional(),
    timezone: z.string().trim().min(1).max(100).optional(),
  })
  .refine(
    ({ layout, refreshInterval, timezone }) =>
      layout !== undefined ||
      refreshInterval !== undefined ||
      timezone !== undefined,
    { message: "At least one preference field is required" },
  );

export type PreferenceCategory = {
  id: string;
  name: string;
  position: number;
};

export type PreferenceSnapshot = {
  layout: z.infer<typeof layoutSchema>;
  refreshInterval: z.infer<typeof refreshIntervalSchema>;
  timezone: string;
  revision: number;
  categories: PreferenceCategory[];
};

type PersistedPreference = {
  layout: string;
  refreshInterval: number;
  timezone: string;
  revision: number;
};

export function buildPreferenceSnapshot(
  preference: PersistedPreference | null,
  categories: PreferenceCategory[],
): PreferenceSnapshot {
  const parsed = preference
    ? {
        layout: layoutSchema.parse(preference.layout),
        refreshInterval: refreshIntervalSchema.parse(
          preference.refreshInterval,
        ),
        timezone: preference.timezone,
        revision: preference.revision,
      }
    : { ...DEFAULT_PREFERENCES, revision: 0 };

  return {
    ...parsed,
    categories: [...categories].sort((left, right) => {
      if (left.position !== right.position)
        return left.position - right.position;
      return left.id.localeCompare(right.id);
    }),
  };
}

export function assertCompleteCategoryOrder(
  categories: PreferenceCategory[],
  orderedCategoryIds: string[],
) {
  const categoryIds = new Set(categories.map((category) => category.id));
  const orderedIds = new Set(orderedCategoryIds);

  if (
    orderedCategoryIds.length !== categories.length ||
    orderedIds.size !== orderedCategoryIds.length ||
    orderedIds.size !== categoryIds.size ||
    [...orderedIds].some((id) => !categoryIds.has(id))
  ) {
    throw new Error("Category order must contain each category exactly once");
  }
}
