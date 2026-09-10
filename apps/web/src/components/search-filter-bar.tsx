import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@feedline-monorepo/ui/components/dropdown-menu";
import { CalendarRange, ChevronDown, FolderOpen, Rss, X } from "lucide-react";
import { useId } from "react";

import {
  type ActiveFilter,
  DATE_PRESETS,
  datePresetLabel,
  type SearchFilters,
  UNCATEGORIZED_LABEL,
} from "@/lib/search-filters";

/**
 * A radio group's value is one string, so uncategorized needs a name in the same
 * space as the category ids. A word cannot collide with a UUID.
 */
const UNCATEGORIZED_VALUE = "uncategorized";

type NavigationSnapshot = {
  categories: Array<{
    id: string;
    name: string;
    feeds: Array<{ feedId: string; title: string; customTitle: string | null }>;
  }>;
  uncategorized: {
    feeds: Array<{ feedId: string; title: string; customTitle: string | null }>;
  };
};

const TRIGGER_CLASSES =
  "inline-flex min-h-11 items-center gap-2 rounded-md border px-3 font-medium text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background data-[active=true]:border-primary data-[active=true]:bg-accent data-[active=true]:text-accent-foreground";

export function SearchFilterBar({
  filters,
  navigation,
  activeFilters,
  onChange,
  onClearAll,
}: {
  filters: SearchFilters;
  navigation: NavigationSnapshot | undefined;
  activeFilters: ActiveFilter[];
  onChange: (next: Partial<SearchFilters>) => void;
  onClearAll: () => void;
}) {
  const fromId = useId();
  const toId = useId();

  const feeds = [
    ...(navigation?.categories.flatMap((category) => category.feeds) ?? []),
    ...(navigation?.uncategorized.feeds ?? []),
  ];
  const categories = navigation?.categories ?? [];
  const selectedFeed = feeds.find((feed) => feed.feedId === filters.feed);
  const selectedCategory = categories.find(
    (category) => category.id === filters.category,
  );
  const categoryValue = filters.uncategorized
    ? UNCATEGORIZED_VALUE
    : (filters.category ?? "all");
  const categoryTriggerLabel = filters.uncategorized
    ? UNCATEGORIZED_LABEL
    : (selectedCategory?.name ?? "Any category");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger
            className={TRIGGER_CLASSES}
            data-active={Boolean(filters.feed)}
          >
            <Rss aria-hidden="true" size={16} />
            <span className="max-w-40 truncate">
              {selectedFeed
                ? selectedFeed.customTitle || selectedFeed.title
                : "Any source"}
            </span>
            <ChevronDown aria-hidden="true" size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-80 w-64 overflow-y-auto">
            <DropdownMenuRadioGroup
              onValueChange={(value) =>
                onChange({
                  feed: value === "all" ? undefined : value,
                  category: undefined,
                })
              }
              value={filters.feed ?? "all"}
            >
              <DropdownMenuRadioItem value="all">
                Any source
              </DropdownMenuRadioItem>
              <DropdownMenuSeparator />
              {feeds.map((feed) => (
                <DropdownMenuRadioItem key={feed.feedId} value={feed.feedId}>
                  <span className="truncate">
                    {feed.customTitle || feed.title}
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger
            className={TRIGGER_CLASSES}
            data-active={Boolean(filters.category || filters.uncategorized)}
          >
            <FolderOpen aria-hidden="true" size={16} />
            <span className="max-w-40 truncate">{categoryTriggerLabel}</span>
            <ChevronDown aria-hidden="true" size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-80 w-56 overflow-y-auto">
            <DropdownMenuRadioGroup
              onValueChange={(value) =>
                onChange({
                  category:
                    value === "all" || value === UNCATEGORIZED_VALUE
                      ? undefined
                      : value,
                  uncategorized:
                    value === UNCATEGORIZED_VALUE ? true : undefined,
                  feed: undefined,
                })
              }
              value={categoryValue}
            >
              <DropdownMenuRadioItem value="all">
                Any category
              </DropdownMenuRadioItem>
              <DropdownMenuSeparator />
              {categories.map((category) => (
                <DropdownMenuRadioItem key={category.id} value={category.id}>
                  <span className="truncate">{category.name}</span>
                </DropdownMenuRadioItem>
              ))}
              <DropdownMenuRadioItem value={UNCATEGORIZED_VALUE}>
                {UNCATEGORIZED_LABEL}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger
            className={TRIGGER_CLASSES}
            data-active={Boolean(filters.date || filters.from || filters.to)}
          >
            <CalendarRange aria-hidden="true" size={16} />
            <span className="max-w-48 truncate">
              {datePresetLabel(filters)}
            </span>
            <ChevronDown aria-hidden="true" size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-64">
            <DropdownMenuRadioGroup
              onValueChange={(value) =>
                onChange({
                  date:
                    value === "any"
                      ? undefined
                      : (value as SearchFilters["date"]),
                  from: undefined,
                  to: undefined,
                })
              }
              value={filters.date ?? "any"}
            >
              <DropdownMenuRadioItem value="any">
                Any time
              </DropdownMenuRadioItem>
              {DATE_PRESETS.map((preset) => (
                <DropdownMenuRadioItem key={preset.value} value={preset.value}>
                  {preset.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <div className="grid gap-2 p-2">
              <p className="font-medium text-muted-foreground text-xs uppercase tracking-[0.12em]">
                Custom range
              </p>
              <label
                className="grid gap-1 text-muted-foreground text-xs"
                htmlFor={fromId}
              >
                From
                <input
                  className="min-h-11 rounded-md border bg-background px-2 text-foreground text-sm"
                  id={fromId}
                  max={filters.to}
                  onChange={(event) =>
                    onChange({
                      from: event.target.value || undefined,
                      date: undefined,
                    })
                  }
                  type="date"
                  value={filters.from ?? ""}
                />
              </label>
              <label
                className="grid gap-1 text-muted-foreground text-xs"
                htmlFor={toId}
              >
                To
                <input
                  className="min-h-11 rounded-md border bg-background px-2 text-foreground text-sm"
                  id={toId}
                  min={filters.from}
                  onChange={(event) =>
                    onChange({
                      to: event.target.value || undefined,
                      date: undefined,
                    })
                  }
                  type="date"
                  value={filters.to ?? ""}
                />
              </label>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {activeFilters.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground text-xs uppercase tracking-[0.12em]">
            Filtering by
          </span>
          {activeFilters.map((filter) => (
            <button
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border bg-accent px-3 text-accent-foreground text-xs transition-colors hover:bg-muted"
              key={filter.key}
              onClick={() =>
                onChange(
                  filter.key === "date"
                    ? { date: undefined, from: undefined, to: undefined }
                    : { [filter.key]: undefined },
                )
              }
              type="button"
            >
              <span className="max-w-40 truncate">{filter.label}</span>
              <X aria-hidden="true" size={12} />
              <span className="sr-only">Remove this filter</span>
            </button>
          ))}
          <button
            className="min-h-8 rounded-full px-2 text-muted-foreground text-xs underline underline-offset-4 hover:text-foreground"
            onClick={onClearAll}
            type="button"
          >
            Clear filters
          </button>
        </div>
      ) : null}
    </div>
  );
}
