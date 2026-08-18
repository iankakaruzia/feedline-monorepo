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

function isValidTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const preferencePatchSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    layout: layoutSchema.optional(),
    refreshInterval: refreshIntervalSchema.optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine(isValidTimeZone, { message: "Unknown time zone" })
      .optional(),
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

export class PreferenceConflictError extends Error {
  readonly snapshot: PreferenceSnapshot;

  constructor(snapshot: PreferenceSnapshot) {
    super("Preferences changed elsewhere");
    this.name = "PreferenceConflictError";
    this.snapshot = snapshot;
  }
}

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
        layout:
          layoutSchema.safeParse(preference.layout).data ??
          DEFAULT_PREFERENCES.layout,
        refreshInterval:
          refreshIntervalSchema.safeParse(preference.refreshInterval).data ??
          DEFAULT_PREFERENCES.refreshInterval,
        timezone:
          z
            .string()
            .trim()
            .refine(isValidTimeZone)
            .safeParse(preference.timezone).data ??
          DEFAULT_PREFERENCES.timezone,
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
