/**
 * Every keyboard shortcut Feedline answers to, and the single rule that decides
 * which one a keystroke means.
 *
 * The registry below is the one source of truth for three readers: the global
 * listener that dispatches a keystroke, the `?` overlay that documents the set,
 * and the command palette that shows a hint beside an action it duplicates. A
 * shortcut that exists in the listener but not in the overlay is undiscoverable,
 * and one that exists in the overlay but not in the listener is a lie, so both
 * come from here.
 */

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * The parts of a keyboard event this decision needs. Typed structurally rather
 * than as a KeyboardEvent so the rule stays a pure function, testable without a
 * DOM, while still accepting a real event unchanged.
 */
export type ShortcutEvent = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  target?: unknown;
};

export type ShortcutId =
  | "next-item"
  | "previous-item"
  | "open-item"
  | "toggle-read"
  | "toggle-bookmark"
  | "go-home"
  | "go-saved"
  | "go-feeds"
  | "focus-search"
  | "open-palette"
  | "open-help";

export type ShortcutGroup = "Reading" | "Going places" | "Everywhere";

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  "Reading",
  "Going places",
  "Everywhere",
];

/**
 * One way to press a shortcut, as the keys are pressed in order. `g h` is a
 * sequence of two; `o` is a sequence of one. The token `Mod` is written out per
 * platform at render time, since the key it names differs by machine while the
 * registry is shared by every machine.
 */
export type ChordSequence = readonly string[];

export type Shortcut = {
  id: ShortcutId;
  /** Alternative ways to press the same shortcut. */
  sequences: readonly ChordSequence[];
  description: string;
  group: ShortcutGroup;
};

export const SHORTCUTS: readonly Shortcut[] = [
  {
    id: "next-item",
    sequences: [["j"]],
    description: "Move to the next item",
    group: "Reading",
  },
  {
    id: "previous-item",
    sequences: [["k"]],
    description: "Move to the previous item",
    group: "Reading",
  },
  {
    id: "open-item",
    sequences: [["o"], ["Enter"]],
    description: "Open the item",
    group: "Reading",
  },
  {
    id: "toggle-read",
    sequences: [["m"]],
    description: "Mark the item read or unread",
    group: "Reading",
  },
  {
    id: "toggle-bookmark",
    sequences: [["s"]],
    description: "Save the item, or remove it from saved",
    group: "Reading",
  },
  {
    id: "go-home",
    sequences: [["g", "h"]],
    description: "Go to all items",
    group: "Going places",
  },
  {
    id: "go-saved",
    sequences: [["g", "s"]],
    description: "Go to saved items",
    group: "Going places",
  },
  {
    id: "go-feeds",
    sequences: [["g", "f"]],
    description: "Go to feeds",
    group: "Going places",
  },
  {
    id: "focus-search",
    sequences: [["/"]],
    description: "Search",
    group: "Going places",
  },
  {
    id: "open-palette",
    sequences: [["Mod", "K"]],
    description: "Open the command palette",
    group: "Everywhere",
  },
  {
    id: "open-help",
    sequences: [["?"]],
    description: "Show this list of shortcuts",
    group: "Everywhere",
  },
];

/** How a chord token is written on the machine reading it. */
export function formatChord(token: string, isApplePlatform: boolean): string {
  if (token !== "Mod") return token;
  return isApplePlatform ? "⌘" : "Ctrl";
}

/** The key that opens a sequence, and how long it waits for the key that completes it. */
const PREFIX_KEY = "g";
export const PREFIX_TIMEOUT_MS = 1500;

export type PendingPrefix = { key: string; startedAt: number } | null;

export type ShortcutResolution = {
  /** The shortcut this keystroke completed, if it completed one. */
  id: ShortcutId | null;
  /** The prefix still waiting for the key that completes it. */
  pending: PendingPrefix;
  /** Whether the keystroke was Feedline's, and the browser should not also act on it. */
  handled: boolean;
};

const PREFIXED: Record<string, ShortcutId> = {
  h: "go-home",
  s: "go-saved",
  f: "go-feeds",
};

const SINGLE: Record<string, ShortcutId> = {
  j: "next-item",
  k: "previous-item",
  o: "open-item",
  m: "toggle-read",
  s: "toggle-bookmark",
};

function isEditableTarget(target: unknown) {
  if (typeof target !== "object" || target === null) return false;
  const element = target as { tagName?: unknown; isContentEditable?: unknown };
  if (element.isContentEditable === true) return true;
  return (
    typeof element.tagName === "string" && EDITABLE_TAGS.has(element.tagName)
  );
}

/**
 * What a keystroke means, given the prefix that may still be waiting for it.
 *
 * Pure and total: it reads the clock through `now` rather than calling one, so
 * the timeout on a half-typed `g` is as testable as the keys themselves. The
 * caller owns the returned `pending` — this function remembers nothing.
 */
export function resolveShortcut(
  event: ShortcutEvent,
  pending: PendingPrefix,
  now: number,
): ShortcutResolution {
  // A prefix that has waited too long was never a prefix. Expiring it on the next
  // keystroke rather than on a timer means a `g` left behind by a distraction
  // cannot silently eat an `s` typed a minute later.
  const active =
    pending && now - pending.startedAt <= PREFIX_TIMEOUT_MS ? pending : null;
  const unchanged: ShortcutResolution = {
    id: null,
    pending: active,
    handled: false,
  };
  const cancelled: ShortcutResolution = {
    id: null,
    pending: null,
    handled: false,
  };

  if (event.isComposing) return unchanged;

  // The palette is a chord, not a letter someone is typing, so it opens from
  // anywhere — including from inside the search field it can navigate away from.
  if (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    event.key.toLowerCase() === "k"
  ) {
    return { id: "open-palette", pending: null, handled: true };
  }

  if (event.altKey || event.ctrlKey || event.metaKey) return unchanged;

  // Escape abandons a half-typed sequence but never claims the keystroke: an open
  // dialog is waiting for the same key, and closing it is the more urgent meaning.
  if (event.key === "Escape") return active ? cancelled : unchanged;

  // A text field has first claim on every ordinary character, and a prefix started
  // outside one does not survive the reader moving into it.
  if (isEditableTarget(event.target)) return active ? cancelled : unchanged;

  if (active) {
    const id = PREFIXED[event.key];
    return { id: id ?? null, pending: null, handled: id !== undefined };
  }

  if (event.key === PREFIX_KEY && !event.shiftKey) {
    return {
      id: null,
      pending: { key: PREFIX_KEY, startedAt: now },
      handled: true,
    };
  }

  // `?` and `/` share one physical key on most layouts, so `?` is matched by the
  // character it produces and keeps the Shift that produced it.
  if (event.key === "?") {
    return { id: "open-help", pending: null, handled: true };
  }
  if (event.key === "/") {
    return { id: "focus-search", pending: null, handled: true };
  }

  if (event.shiftKey) return unchanged;

  const id = SINGLE[event.key];
  return id ? { id, pending: null, handled: true } : unchanged;
}
