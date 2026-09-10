import {
  Command,
  CommandCollection,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandViewport,
} from "@feedline-monorepo/ui/components/command";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogPopup,
  DialogPortal,
  DialogViewport,
} from "@feedline-monorepo/ui/components/dialog";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId, useMemo } from "react";
import { ShortcutSequence } from "@/components/shortcut-keys";
import {
  buildCommandGroups,
  type CommandAction,
  type CommandGroup as CommandActionGroup,
} from "@/lib/command-actions";
import { SPLIT_MEDIA_QUERY } from "@/lib/layout-preference";
import { useLayoutPreference } from "@/lib/use-layout-preference";
import { useMediaQuery } from "@/lib/use-media-query";
import { trpc } from "@/utils/trpc";

/**
 * Cmd/Ctrl+K: one field that reaches every destination, every category, every
 * feed, and every layout.
 *
 * It is built on the shared command primitive inside the shared dialog, so the
 * focus trap, the return of focus to whatever the reader was on, the combobox
 * roles and the arrow-key handling are the library's rather than a third
 * hand-rolled copy of the ones already in this codebase.
 */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const layout = useLayoutPreference();
  const navigation = useQuery(trpc.ingestion.navigation.queryOptions());
  const isWideViewport = useMediaQuery(SPLIT_MEDIA_QUERY);
  const activationHintId = useId();

  // Base UI keys its collection off `items` identity, so a fresh array on every
  // render would re-filter the whole list for renders that changed nothing in it.
  const groups = useMemo(
    () =>
      buildCommandGroups({
        navigation: navigation.data,
        layout: layout.preferred,
        isSplitAvailable: isWideViewport,
      }),
    [navigation.data, layout.preferred, isWideViewport],
  );

  const run = (action: CommandAction) => {
    onOpenChange(false);
    const { target } = action;
    switch (target.kind) {
      case "route":
        void navigate({ to: target.to });
        return;
      case "category":
        void navigate({
          to: "/dashboard",
          search: { category: target.categoryId },
        });
        return;
      case "uncategorized":
        void navigate({ to: "/dashboard", search: { uncategorized: true } });
        return;
      case "feed":
        void navigate({ to: "/dashboard", search: { feed: target.feedId } });
        return;
      case "layout":
        layout.setLayout(target.layout);
        return;
    }
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport align="top">
          <DialogPopup aria-label="Command palette" className="max-w-xl">
            <Command
              autoHighlight="always"
              inline
              items={groups}
              itemToStringValue={(action: CommandAction) => action.label}
              keepHighlight
              open
            >
              <CommandInput
                aria-describedby={activationHintId}
                aria-label="Search for a destination or a setting"
                placeholder="Go to a feed, a category, or a layout…"
              />
              <DialogClose className="sr-only">
                Close the command palette
              </DialogClose>

              <CommandViewport>
                <CommandEmpty>
                  Nothing matches that. Try a feed or category name.
                </CommandEmpty>

                <CommandList>
                  {(group: CommandActionGroup) => (
                    <CommandGroup items={group.items} key={group.value}>
                      <CommandGroupLabel>{group.value}</CommandGroupLabel>
                      <CommandCollection>
                        {(action: CommandAction) => (
                          <CommandItem
                            key={action.value}
                            onClick={() => run(action)}
                            value={action}
                          >
                            <span className="min-w-0 truncate">
                              {action.label}
                            </span>
                            {action.hint ? (
                              <span className="shrink-0 text-muted-foreground text-xs">
                                {action.hint}
                              </span>
                            ) : null}
                          </CommandItem>
                        )}
                      </CommandCollection>
                    </CommandGroup>
                  )}
                </CommandList>
              </CommandViewport>

              <footer className="flex items-center justify-end gap-4 border-t bg-secondary px-4 py-2 text-muted-foreground text-xs">
                <span className="sr-only" id={activationHintId}>
                  Use the arrow keys to move through the list and Enter to go to
                  the highlighted item.
                </span>
                <span aria-hidden="true" className="flex items-center gap-1.5">
                  <ShortcutSequence sequence={["↑", "↓"]} />
                  to move
                </span>
                <span aria-hidden="true" className="flex items-center gap-1.5">
                  <ShortcutSequence sequence={["Enter"]} />
                  to go
                </span>
                <span aria-hidden="true" className="flex items-center gap-1.5">
                  <ShortcutSequence sequence={["Esc"]} />
                  to close
                </span>
              </footer>
            </Command>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
