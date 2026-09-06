import type { PreferenceSnapshot } from "@feedline-monorepo/api/preferences";

export type FeedLayout = PreferenceSnapshot["layout"];
export type FeedRowVariant = "standard" | "compact";

export const SPLIT_MEDIA_QUERY = "(min-width: 72rem)";

export const LAYOUT_OPTIONS = [
  { value: "standard", label: "Standard" },
  { value: "compact", label: "Compact" },
  { value: "split", label: "Split" },
] as const satisfies ReadonlyArray<{ value: FeedLayout; label: string }>;

export function resolveLayout(
  preferred: FeedLayout,
  isWideViewport: boolean,
): FeedLayout {
  if (preferred === "split" && !isWideViewport) return "standard";
  return preferred;
}

export function rowVariantFor(resolvedLayout: FeedLayout): FeedRowVariant {
  return resolvedLayout === "standard" ? "standard" : "compact";
}

export function isSplitUnavailable(
  preferred: FeedLayout,
  isWideViewport: boolean,
): boolean {
  return preferred === "split" && !isWideViewport;
}

export function layoutAnnouncement(
  preferred: FeedLayout,
  isWideViewport: boolean,
): string {
  if (isSplitUnavailable(preferred, isWideViewport)) {
    return "Split layout selected. This window is too narrow, so items are shown in the standard single column.";
  }
  const option = LAYOUT_OPTIONS.find(({ value }) => value === preferred);
  return `${option?.label ?? "Standard"} layout selected.`;
}

export function recordLayoutChangeIntent(
  currentPreferred: FeedLayout,
  nextPreferred: FeedLayout,
  record: () => void,
): void {
  if (currentPreferred !== nextPreferred) {
    record();
  }
}

export function shouldAttemptLayoutUpdate(
  revision: number | undefined,
  currentPreferred: FeedLayout,
  nextPreferred: FeedLayout,
  isPending: boolean,
): revision is number {
  if (revision === undefined) return false;
  if (nextPreferred === currentPreferred) return false;
  if (isPending) return false;
  return true;
}

export function recordLayoutPreferenceSuccessIntent(
  previousLayout: FeedLayout | undefined,
  submittedLayout: FeedLayout | undefined,
  record: () => void,
): void {
  if (previousLayout === undefined || submittedLayout === undefined) return;
  recordLayoutChangeIntent(previousLayout, submittedLayout, record);
}
