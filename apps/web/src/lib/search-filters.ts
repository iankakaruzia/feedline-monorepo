export const DATE_PRESETS = [
  { value: "today", label: "Today", days: 1 },
  { value: "7d", label: "Past 7 days", days: 7 },
  { value: "30d", label: "Past 30 days", days: 30 },
  { value: "1y", label: "Past year", days: 365 },
] as const;

export type DatePreset = (typeof DATE_PRESETS)[number]["value"];
export type SearchSort = "relevance" | "newest";

export type SearchFilters = {
  q?: string;
  feed?: string;
  category?: string;
  uncategorized?: true;
  date?: DatePreset;
  from?: string;
  to?: string;
  sort?: SearchSort;
};

/** A calendar date in the reader's own timezone, matching what a date input gives. */
export function toCalendarDate(value: Date) {
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, "0");
  const day = `${value.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * The absolute range the server is asked for. Presets stay in the URL by name so the
 * menu can show what is selected, and resolve to dates only at query time — a stored
 * timestamp would change on every render and never settle into a stable query key.
 */
export function resolveDateRange(
  filters: Pick<SearchFilters, "date" | "from" | "to">,
  now = new Date(),
): { from?: string; to?: string } {
  if (filters.date) {
    const preset = DATE_PRESETS.find((entry) => entry.value === filters.date);
    if (!preset) return {};
    const start = new Date(now);
    start.setDate(start.getDate() - (preset.days - 1));
    return { from: toCalendarDate(start), to: toCalendarDate(now) };
  }

  return {
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
  };
}

export function datePresetLabel(filters: SearchFilters) {
  if (filters.date) {
    return (
      DATE_PRESETS.find((entry) => entry.value === filters.date)?.label ??
      "Any time"
    );
  }
  if (filters.from && filters.to) return `${filters.from} to ${filters.to}`;
  if (filters.from) return `From ${filters.from}`;
  if (filters.to) return `Until ${filters.to}`;
  return "Any time";
}

export type ActiveFilter = {
  key: "feed" | "category" | "date";
  label: string;
};

/** The name a scope filter goes by, so a chip and a menu cannot disagree. */
export const UNCATEGORIZED_LABEL = "Uncategorized";

type SourceLookup = {
  feeds: Array<{ feedId: string; title: string; customTitle: string | null }>;
  categories: Array<{ id: string; name: string }>;
};

/**
 * The filters currently narrowing results, named the way the reader chose them, so
 * the no-results state can say what is on and offer to clear it.
 */
export function describeActiveFilters(
  filters: SearchFilters,
  sources: SourceLookup,
): ActiveFilter[] {
  const active: ActiveFilter[] = [];

  if (filters.feed) {
    const feed = sources.feeds.find((entry) => entry.feedId === filters.feed);
    active.push({
      key: "feed",
      label: feed?.customTitle || feed?.title || "Unknown feed",
    });
  }
  if (filters.category) {
    const category = sources.categories.find(
      (entry) => entry.id === filters.category,
    );
    active.push({
      key: "category",
      label: category?.name ?? "Unknown category",
    });
  }
  // It narrows the same axis a category does, so it is the same kind of chip.
  if (filters.uncategorized) {
    active.push({ key: "category", label: UNCATEGORIZED_LABEL });
  }
  if (filters.date || filters.from || filters.to) {
    active.push({ key: "date", label: datePresetLabel(filters) });
  }

  return active;
}
