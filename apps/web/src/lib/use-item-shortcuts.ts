import type { KeyboardEvent, PointerEvent } from "react";
import { useEffect, useRef } from "react";
import {
  type ShortcutSurface,
  useShortcuts,
} from "@/components/shortcuts-provider";
import { nextCursorIndex } from "@/lib/item-cursor";

/**
 * Adds the calling screen to the shortcut stack for as long as it is on screen.
 *
 * The surface is read through a ref at dispatch time, so a screen may hand in
 * fresh closures on every render — over items that just paged in, or a read
 * state that just changed — without unregistering and re-registering the
 * keyboard each time, and a handler it stops offering stops being called.
 */
export function useShortcutSurface(surface: ShortcutSurface, enabled = true) {
  const { registerSurface } = useShortcuts();
  const latest = useRef(surface);

  useEffect(() => {
    latest.current = surface;
  });

  useEffect(() => {
    if (!enabled) return;
    return registerSurface(() => latest.current);
  }, [enabled, registerSurface]);
}

const ROW_SELECTOR = "[data-item-row]";
const CONTROL_SELECTOR = "a, button, input, select, textarea, [tabindex]";

/** The row the reader is on: the one containing whatever the browser has focused. */
function focusedRow(): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  return active.closest<HTMLElement>(ROW_SELECTOR);
}

/**
 * Moves the cursor by moving focus. The browser then owns the focus ring, the
 * screen-reader announcement, and the fact that only one row can hold it — none
 * of which a second copy of "which row is selected" in React state could have
 * guaranteed against a pointer moving focus behind its back.
 */
function moveCursor(direction: "next" | "previous") {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(ROW_SELECTOR));
  const current = focusedRow();
  const index = nextCursorIndex(
    current ? rows.indexOf(current) : -1,
    rows.length,
    direction,
  );
  if (index === null) return;

  const row = rows[index];
  if (!row) return;
  // Focus without scrolling, then scroll deliberately: `block: "nearest"` moves
  // the list by one row rather than jumping the cursor to the middle of the view.
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}

/**
 * Presses one of the row's own controls.
 *
 * `m` and `s` do not re-implement marking and saving; they click the button the
 * pointer would have clicked. Four screens render these rows, each with its own
 * optimistic update, live region and undo, and this is what keeps the keyboard
 * from being a fifth implementation that drifts from all of them.
 */
function pressRowControl(attribute: string) {
  focusedRow()?.querySelector<HTMLElement>(`[${attribute}]`)?.click();
}

/**
 * Wires `j`, `k`, `o`, `m` and `s` to whichever list of rows is on screen.
 *
 * With no cursor anywhere, the item shortcuts do nothing rather than guessing at
 * a row: `j` is how a reader says which item they mean, and acting on an item
 * nobody pointed at is the one outcome worth avoiding.
 */
export function useItemShortcuts(enabled = true) {
  useShortcutSurface(
    {
      next: () => moveCursor("next"),
      previous: () => moveCursor("previous"),
      open: () => pressRowControl("data-item-open"),
      toggleRead: () => pressRowControl("data-item-read"),
      toggleBookmark: () => pressRowControl("data-item-save"),
    },
    enabled,
  );
}

/**
 * What a row focused by the cursor looks like.
 *
 * An inset ring rather than the application's usual offset one, because a row is
 * full-bleed: an offset ring would draw over its neighbours and, inside the split
 * pane, past the edge that scrolls. It uses `:focus` rather than `:focus-visible`
 * so that pointing at a row shows the cursor too — the pointer moving the cursor
 * is a thing worth seeing, not a thing to hide.
 */
export const ITEM_ROW_CURSOR_CLASSES =
  "focus:outline-none focus:inset-ring-2 focus:inset-ring-ring focus-visible:ring-0 focus-visible:ring-offset-0";

/**
 * The props that make a row a place the cursor can rest.
 *
 * A row is focusable but not tabbable: Tab still steps through the title link and
 * the row's buttons exactly as it did before there were shortcuts, and the row
 * itself is reached with `j` and `k`, or by pointing at it.
 */
export function itemRowProps(itemId: string) {
  return {
    "data-item-row": "",
    "data-item-id": itemId,
    tabIndex: -1,
    /**
     * A pointer moves the cursor too. Clicking a control inside the row focuses
     * that control, which is inside the row and so moves the cursor already;
     * clicking the row's own text focuses nothing in Safari, so the row claims it.
     */
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const target = event.target as HTMLElement;
      if (target.closest(CONTROL_SELECTOR) !== event.currentTarget) return;
      event.currentTarget.focus({ preventScroll: true });
    },
    /**
     * Enter opens the row the cursor is on. It is claimed only when the row itself
     * holds focus, so Enter on the title link, the mark-read button or the save
     * button still means what that control means.
     */
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== "Enter" || event.target !== event.currentTarget) return;
      event.preventDefault();
      event.currentTarget
        .querySelector<HTMLElement>("[data-item-open]")
        ?.click();
    },
  };
}
