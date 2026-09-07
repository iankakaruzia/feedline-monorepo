const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * The parts of a keyboard event this decision needs. Typed structurally rather than
 * as a KeyboardEvent so the rule stays a pure function, testable without a DOM, while
 * still accepting a real event unchanged.
 */
export type BookmarkHotkeyEvent = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  target?: unknown;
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
 * Whether `s` should save or unsave the article being read. It must not while the
 * reader is typing into a field, where `s` is an ordinary letter, and Shift is
 * excluded so a capital S stays available for whatever claims it later.
 */
export function shouldToggleBookmark(event: BookmarkHotkeyEvent) {
  if (event.key !== "s") return false;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return false;
  }
  if (event.isComposing) return false;
  return !isEditableTarget(event.target);
}
