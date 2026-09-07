import type { FeedLayout } from "./layout-preference";

export type ChecklistStep = {
  id: "feeds" | "categories" | "layout";
  title: string;
  description: string;
  done: boolean;
  actionLabel: string;
};

/**
 * The three things worth knowing after onboarding, in the order they become
 * useful: get something to read, organize it, then make the reading itself
 * yours.
 *
 * Every step is derived from state the application shell already holds, so the
 * list ticks itself off as the reader works and can never disagree with what
 * they actually have. Nothing here is a tour: there is no sequence to follow
 * and no step that blocks another.
 */
export function getChecklistSteps({
  feedCount,
  categoryCount,
  layout,
}: {
  feedCount: number;
  categoryCount: number;
  layout: FeedLayout;
}): ChecklistStep[] {
  return [
    {
      id: "feeds",
      title: "Follow a few sites",
      description: "Everything you read starts with a feed.",
      done: feedCount > 0,
      actionLabel: "Add feeds",
    },
    {
      id: "categories",
      title: "Group them into categories",
      description: "Categories give you a sidebar you can navigate by subject.",
      done: categoryCount > 0,
      actionLabel: "Manage categories",
    },
    {
      id: "layout",
      title: "Pick a reading layout",
      description:
        "Standard, compact, and split each suit a different way of reading.",
      done: layout !== "standard",
      actionLabel: "Change layout",
    },
  ];
}

export function isChecklistComplete(steps: readonly ChecklistStep[]): boolean {
  return steps.every((step) => step.done);
}

export function checklistProgressLabel(
  steps: readonly ChecklistStep[],
): string {
  const done = steps.filter((step) => step.done).length;
  return `${done} of ${steps.length} done`;
}

/**
 * Dismissal is per reader and per device, which is what it is: a preference
 * about this browser's chrome, not account data worth a column and a migration.
 * localStorage rather than sessionStorage, so dismissing it means dismissing it.
 */
const STORAGE_KEY_PREFIX = "feedline:getting-started:v1:";

const fallbackDismissed = new Set<string>();

function storageKey(ownerId: string): string {
  return `${STORAGE_KEY_PREFIX}${ownerId}`;
}

function resolveStorage(
  storage?: Pick<Storage, "getItem" | "setItem">,
): Pick<Storage, "getItem" | "setItem"> | undefined {
  if (storage) return storage;
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function isChecklistDismissed(
  ownerId: string,
  storage?: Pick<Storage, "getItem" | "setItem">,
): boolean {
  if (fallbackDismissed.has(ownerId)) return true;

  const resolved = resolveStorage(storage);
  if (!resolved) return false;

  try {
    return resolved.getItem(storageKey(ownerId)) !== null;
  } catch {
    return false;
  }
}

export function dismissChecklist(
  ownerId: string,
  storage?: Pick<Storage, "getItem" | "setItem">,
): void {
  fallbackDismissed.add(ownerId);

  const resolved = resolveStorage(storage);
  if (!resolved) return;

  try {
    resolved.setItem(storageKey(ownerId), "1");
  } catch {
    // The in-memory record above keeps it dismissed for this page at least.
  }
}
