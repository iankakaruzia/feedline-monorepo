import {
  Dialog,
  DialogBackdrop,
  DialogDescription,
  DialogDismiss,
  DialogHeader,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
} from "@feedline-monorepo/ui/components/dialog";
import { useRef } from "react";
import { ShortcutSequences } from "@/components/shortcut-keys";
import { SHORTCUT_GROUPS, SHORTCUTS } from "@/lib/shortcuts";

/**
 * The `?` overlay: the whole shortcut set, in the reader's own words.
 *
 * It is built from the registry rather than written out again, so a shortcut can
 * never be added to the keyboard and forgotten here.
 */
export function ShortcutHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // Focus opens on the reference itself rather than on the close button, so the
  // arrow keys scroll the list straight away and the dismiss control is one Tab
  // behind it instead of wearing the focus ring the moment the overlay appears.
  const referenceRef = useRef<HTMLDivElement>(null);

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup className="max-w-xl" initialFocus={referenceRef}>
            <DialogHeader>
              <div className="min-w-0">
                <DialogTitle>Keyboard shortcuts</DialogTitle>
                <DialogDescription className="mt-1">
                  Single keys work anywhere except inside a text field, where
                  they type.
                </DialogDescription>
              </div>
              <DialogDismiss />
            </DialogHeader>

            {/* Focusable so the arrow keys scroll on arrival, but a region
                rather than a control, so it wears no focus ring of its own. */}
            <div
              className="min-h-0 flex-1 overflow-y-auto px-5 py-4 focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
              ref={referenceRef}
              tabIndex={-1}
            >
              {SHORTCUT_GROUPS.map((group) => (
                <section className="not-first:mt-6" key={group}>
                  <h3 className="font-medium text-primary text-xs uppercase tracking-[0.12em]">
                    {group}
                  </h3>
                  <dl className="mt-2 divide-y divide-border-subtle">
                    {SHORTCUTS.filter(
                      (shortcut) => shortcut.group === group,
                    ).map((shortcut) => (
                      <div
                        className="flex items-center justify-between gap-6 py-2"
                        key={shortcut.id}
                      >
                        <dt className="min-w-0 text-sm">
                          {shortcut.description}
                        </dt>
                        <dd className="shrink-0">
                          <ShortcutSequences sequences={shortcut.sequences} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>

            {/* Single-letter shortcuts and a screen reader want the same keys.
                Saying so is cheaper than a reader discovering it by pressing j
                and watching the page do nothing. */}
            <footer className="border-t bg-secondary px-5 py-3 text-muted-foreground text-xs leading-relaxed">
              Using a screen reader? In NVDA or JAWS, these single keys reach
              Feedline from focus mode; in browse mode your screen reader keeps
              them for its own navigation. VoiceOver passes them through as they
              are. Every shortcut here also has a control on screen, so nothing
              is reachable only by keyboard.
            </footer>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
