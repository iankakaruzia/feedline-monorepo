import type { PreferenceSnapshot } from "@feedline-monorepo/api/preferences";

export type PreferencePatch = {
  revision: number;
  layout?: PreferenceSnapshot["layout"];
  refreshInterval?: PreferenceSnapshot["refreshInterval"];
  timezone?: string;
};

export type PreferenceStatus = "saving" | "saved" | "rolledBack" | "conflict";

export function applyPreferencePatch(
  snapshot: PreferenceSnapshot,
  patch: PreferencePatch,
): PreferenceSnapshot {
  return {
    ...snapshot,
    ...(patch.layout === undefined ? {} : { layout: patch.layout }),
    ...(patch.refreshInterval === undefined
      ? {}
      : { refreshInterval: patch.refreshInterval }),
    ...(patch.timezone === undefined ? {} : { timezone: patch.timezone }),
  };
}

export function applyCategoryOrder(
  snapshot: PreferenceSnapshot,
  orderedCategoryIds: string[],
): PreferenceSnapshot {
  const categories = new Map(
    snapshot.categories.map((category) => [category.id, category]),
  );

  return {
    ...snapshot,
    categories: orderedCategoryIds.map((id, position) => {
      const category = categories.get(id);
      if (!category) throw new Error("Unknown category");
      return { ...category, position };
    }),
  };
}

export function preferenceStatusMessage(status: PreferenceStatus) {
  switch (status) {
    case "saving":
      return "Saving preferences";
    case "saved":
      return "Preferences saved";
    case "rolledBack":
      return "Preferences could not be saved. Previous values were restored.";
    case "conflict":
      return "Preferences changed in another tab or device. The latest values are shown.";
  }
}
