const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * The parts of a keyboard event this decision needs. Typed structurally rather than
 * as a KeyboardEvent so the rule stays a pure function, testable without a DOM, while
 * still accepting a real event unchanged.
 */
export type SearchHotkeyEvent = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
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
 * Whether `/` should move focus to search. It must not while the reader is typing
 * into a field — a slash is an ordinary character there, and stealing it would make
 * URLs and paths impossible to type.
 */
export function shouldFocusSearch(event: SearchHotkeyEvent) {
  if (event.key !== "/") return false;
  if (event.altKey || event.ctrlKey || event.metaKey) return false;
  if (event.isComposing) return false;
  return !isEditableTarget(event.target);
}
