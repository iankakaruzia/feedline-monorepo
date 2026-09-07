// The narrow subpath, not the package barrel: the web app imports
// DEFAULT_PREFERENCES, and the barrel would drag the Node-only fetch transport
// into the browser bundle.
import { DEFAULT_REFRESH_INTERVAL_SECONDS } from "@feedline-monorepo/feed-ingestion/refresh-policy";
import { z } from "zod";

export const DEFAULT_PREFERENCES = {
  layout: "standard",
  refreshInterval: DEFAULT_REFRESH_INTERVAL_SECONDS,
  timezone: "UTC",
} as const;

export const layoutSchema = z.enum(["standard", "compact", "split"]);
export const refreshIntervalSchema = z.union([
  z.literal(0),
  z.literal(900),
  z.literal(1800),
  z.literal(3600),
]);

export const categoryRevisionSchema = z.object({
  revision: z.number().int().nonnegative(),
});
export const createCategorySchema = categoryRevisionSchema.extend({
  name: z.string().trim().min(1).max(80),
});
export const renameCategorySchema = categoryRevisionSchema.extend({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
});
export const categoryIdMutationSchema = categoryRevisionSchema.extend({
  categoryId: z.string().uuid(),
});
export const reorderCategoriesSchema = categoryRevisionSchema.extend({
  orderedCategoryIds: z.array(z.string().uuid()),
});

export function normalizeCategoryName(name: string) {
  const displayName = name.trim();
  return { name: displayName, normalizedName: displayName.toLowerCase() };
}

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

export type PreferencePatch = z.infer<typeof preferencePatchSchema>;

// Layout is the one preference a guest owns; everything else belongs to an account.
export function isGuestWritablePreferencePatch(patch: PreferencePatch) {
  return patch.refreshInterval === undefined && patch.timezone === undefined;
}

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
  // Null until the reader finishes or skips onboarding. Monotonic, so it never
  // takes part in the revision conflict protocol the other fields obey.
  onboardingCompletedAt: string | null;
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
  onboardingCompletedAt: Date | string | null;
};

function toIsoStringOrNull(value: Date | string | null): string | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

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
        onboardingCompletedAt: toIsoStringOrNull(
          preference.onboardingCompletedAt,
        ),
      }
    : { ...DEFAULT_PREFERENCES, revision: 0, onboardingCompletedAt: null };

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
