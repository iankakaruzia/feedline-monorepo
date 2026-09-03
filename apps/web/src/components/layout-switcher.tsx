import type { LucideProps } from "lucide-react";
import { AlignJustify, Columns2, Rows3 } from "lucide-react";
import type { ComponentType } from "react";
import type { FeedLayout } from "@/lib/layout-preference";
import { LAYOUT_OPTIONS } from "@/lib/layout-preference";

const LAYOUT_ICONS: Record<FeedLayout, ComponentType<LucideProps>> = {
  standard: Rows3,
  compact: AlignJustify,
  split: Columns2,
};

export function LayoutSwitcher({
  value,
  onChange,
  disabled = false,
  splitUnavailable = false,
}: {
  value: FeedLayout;
  onChange: (layout: FeedLayout) => void;
  disabled?: boolean;
  splitUnavailable?: boolean;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">Feed layout</legend>
      <div className="inline-flex rounded-md border bg-background p-0.5">
        {LAYOUT_OPTIONS.map((option) => {
          const Icon = LAYOUT_ICONS[option.value];
          return (
            <label
              className="relative inline-flex min-h-11 cursor-pointer items-center rounded-sm px-2.5 font-medium text-muted-foreground text-sm transition-colors hover:text-foreground has-[:disabled]:cursor-not-allowed has-[:checked]:bg-accent has-[:checked]:text-accent-foreground has-[:disabled]:opacity-60 has-[:focus-visible]:outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-1 has-[:focus-visible]:ring-offset-background sm:px-3"
              key={option.value}
            >
              <input
                checked={value === option.value}
                className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-sm opacity-0 disabled:cursor-not-allowed"
                disabled={disabled}
                name="feed-layout"
                onChange={() => onChange(option.value)}
                type="radio"
                value={option.value}
              />
              <span className="pointer-events-none inline-flex items-center gap-2">
                <Icon aria-hidden="true" size={16} />
                {option.label}
              </span>
            </label>
          );
        })}
      </div>
      {splitUnavailable ? (
        <p className="mt-2 text-muted-foreground text-xs">
          Split needs a wider window. Showing the standard list for now.
        </p>
      ) : null}
    </fieldset>
  );
}
