import type { PreferenceSnapshot } from "@feedline-monorepo/api/preferences";

export type PreferencePatch = {
  revision: number;
  layout?: PreferenceSnapshot["layout"];
  refreshInterval?: PreferenceSnapshot["refreshInterval"];
  timezone?: string;
};

export type PreferenceStatus =
  | "saving"
  | "saved"
  | "rolledBack"
  | "conflict"
  | "validation"
  | "deleteScheduled"
  | "undoRestored";

export function isExternalPreferenceUpdate(message: unknown, sourceId: string) {
  return (
    message !== null &&
    typeof message === "object" &&
    (message as { type?: unknown }).type === "preferences-updated" &&
    (message as { sourceId?: unknown }).sourceId !== sourceId
  );
}

export function announcePreferenceChange(
  ownerId: string | undefined,
  sourceId: string,
) {
  if (!ownerId || typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(`feedline-preferences:${ownerId}`);
  channel.postMessage({ sourceId, type: "preferences-updated" });
  channel.close();
}

export function isPreferenceConflict(error: unknown) {
  if (!error || typeof error !== "object" || !("data" in error)) {
    return false;
  }
  const data = (error as { data?: { code?: unknown } }).data;
  return data?.code === "CONFLICT";
}

function withDenseCategoryPositions(
  categories: PreferenceSnapshot["categories"],
): PreferenceSnapshot["categories"] {
  return categories.map((category, position) => ({ ...category, position }));
}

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
  const orderedIds = new Set(orderedCategoryIds);

  if (
    orderedCategoryIds.length !== snapshot.categories.length ||
    orderedIds.size !== orderedCategoryIds.length ||
    [...orderedIds].some((id) => !categories.has(id))
  ) {
    throw new Error(
      "Category order must contain each active category exactly once",
    );
  }

  return {
    ...snapshot,
    categories: withDenseCategoryPositions(
      orderedCategoryIds.map((id) => {
        const category = categories.get(id);
        if (!category) throw new Error("Unknown category");
        return category;
      }),
    ),
  };
}

export function insertCategoryOptimistically(
  snapshot: PreferenceSnapshot,
  category: Omit<PreferenceSnapshot["categories"][number], "position">,
): PreferenceSnapshot {
  return {
    ...snapshot,
    categories: withDenseCategoryPositions([
      ...snapshot.categories,
      { ...category, position: snapshot.categories.length },
    ]),
  };
}

export function renameCategoryOptimistically(
  snapshot: PreferenceSnapshot,
  categoryId: string,
  name: string,
): PreferenceSnapshot {
  return {
    ...snapshot,
    categories: snapshot.categories.map((category) =>
      category.id === categoryId ? { ...category, name } : { ...category },
    ),
  };
}

export function removeCategoryOptimistically(
  snapshot: PreferenceSnapshot,
  categoryId: string,
): PreferenceSnapshot {
  return {
    ...snapshot,
    categories: withDenseCategoryPositions(
      snapshot.categories.filter((category) => category.id !== categoryId),
    ),
  };
}

export function restoreCategoryOptimistically(
  snapshot: PreferenceSnapshot,
  category: PreferenceSnapshot["categories"][number],
): PreferenceSnapshot {
  const categories = [...snapshot.categories, { ...category }].sort(
    (left, right) =>
      left.position - right.position ||
      (left.id === category.id ? -1 : right.id === category.id ? 1 : 0),
  );

  return { ...snapshot, categories: withDenseCategoryPositions(categories) };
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
    case "validation":
      return "Category name is not valid.";
    case "deleteScheduled":
      return "Category deletion scheduled. You can undo this change.";
    case "undoRestored":
      return "Category restored.";
  }
}

export function categoryValidationMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (message === "A category with that name already exists") return message;
  }
  return "Category name is not valid.";
}

export function clearCategoryError(
  errors: Record<string, string>,
  key: string,
) {
  const next = { ...errors };
  delete next[key];
  return next;
}
