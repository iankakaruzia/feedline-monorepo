/**
 * Delimiters the server wraps matched terms in. They must stay identical to
 * HIGHLIGHT_START and HIGHLIGHT_STOP in `packages/db/src/item-search.ts`; the web app
 * cannot import that package without pulling the database driver into its bundle, so
 * a unit test there compares this file against those constants.
 */
export const HIGHLIGHT_START = "\u0002";
export const HIGHLIGHT_STOP = "\u0003";

export type HighlightSegment = {
  text: string;
  match: boolean;
};

/**
 * Splits delimited text into plain and matched segments so the caller can render
 * matches as elements. Highlighted text never reaches the DOM as markup.
 *
 * Delimiters are stripped from feed content before highlighting, so an unbalanced
 * one can only come from a truncated fragment; it is treated as plain text rather
 * than swallowing the rest of the string.
 */
export function splitHighlight(value: string): HighlightSegment[] {
  const segments: HighlightSegment[] = [];
  let cursor = 0;

  while (cursor < value.length) {
    const start = value.indexOf(HIGHLIGHT_START, cursor);
    const stop = start === -1 ? -1 : value.indexOf(HIGHLIGHT_STOP, start + 1);
    if (start === -1 || stop === -1) break;

    if (start > cursor) {
      segments.push({ text: value.slice(cursor, start), match: false });
    }
    const matched = value.slice(start + 1, stop);
    if (matched) segments.push({ text: matched, match: true });
    cursor = stop + 1;
  }

  const rest = value.slice(cursor);
  if (rest) segments.push({ text: rest, match: false });
  return segments;
}

/** The readable text of a highlighted value, for attributes and fallbacks. */
export function stripHighlight(value: string) {
  return value.split(HIGHLIGHT_START).join("").split(HIGHLIGHT_STOP).join("");
}
