"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { cn } from "@feedline-monorepo/ui/lib/utils";
import { SearchIcon } from "lucide-react";
import type * as React from "react";

/**
 * A filtered list of commands, built on Base UI's autocomplete.
 *
 * `Root` renders no element of its own, so it is re-exported unchanged and keeps
 * its generic over the item type. Everything below it is the same primitive with
 * this design system's spacing and colours.
 */
const Command = Autocomplete.Root;

function CommandInput({ className, ...props }: Autocomplete.Input.Props) {
  return (
    <div className="flex items-center gap-2.5 border-b px-4">
      <SearchIcon
        aria-hidden="true"
        className="shrink-0 text-muted-foreground"
        size={16}
      />
      <Autocomplete.Input
        data-slot="command-input"
        // The only thing in the popup that takes typing, and it holds focus from
        // the moment it opens, so the application's focus ring would outline the
        // obvious.
        className={cn(
          "h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0",
          className,
        )}
        {...props}
      />
    </div>
  );
}

function CommandViewport({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="command-viewport"
      className={cn(
        "min-h-0 flex-1 overflow-y-auto overscroll-contain py-2",
        className,
      )}
      {...props}
    />
  );
}

function CommandList({ ...props }: Autocomplete.List.Props) {
  return <Autocomplete.List data-slot="command-list" {...props} />;
}

/**
 * What the list says when it has nothing to show.
 *
 * The element stays mounted whether or not there are results, because it is the
 * live region that announces the difference — so the padding belongs to the
 * message inside it, not to the element, or an empty region would leave a gap
 * above every result.
 */
function CommandEmpty({
  className,
  children,
  ...props
}: Autocomplete.Empty.Props) {
  return (
    <Autocomplete.Empty data-slot="command-empty" {...props}>
      <p className={cn("px-4 py-6 text-muted-foreground text-sm", className)}>
        {children}
      </p>
    </Autocomplete.Empty>
  );
}

function CommandGroup({ className, ...props }: Autocomplete.Group.Props) {
  return (
    <Autocomplete.Group
      data-slot="command-group"
      className={cn("not-last:mb-2", className)}
      {...props}
    />
  );
}

function CommandGroupLabel({
  className,
  ...props
}: Autocomplete.GroupLabel.Props) {
  return (
    <Autocomplete.GroupLabel
      data-slot="command-group-label"
      className={cn(
        "px-4 py-1.5 font-medium text-primary text-xs uppercase tracking-[0.12em]",
        className,
      )}
      {...props}
    />
  );
}

const CommandCollection = Autocomplete.Collection;

function CommandItem({ className, ...props }: Autocomplete.Item.Props) {
  return (
    <Autocomplete.Item
      data-slot="command-item"
      className={cn(
        "flex min-h-9 cursor-default items-center justify-between gap-4 px-4 text-sm outline-none [scroll-margin-block:0.5rem] data-highlighted:bg-accent data-highlighted:text-accent-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Command,
  CommandCollection,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandViewport,
};
