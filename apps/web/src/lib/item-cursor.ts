/**
 * Where `j` and `k` land.
 *
 * The cursor itself is DOM focus — the row the reader is on is the row the browser
 * has focused — so this module holds only the arithmetic, which is the part worth
 * testing without a browser.
 */

export type CursorDirection = "next" | "previous";

/**
 * The index the cursor moves to, or `null` when there is nowhere to go.
 *
 * It clamps rather than wraps: a reader holding `j` at the end of a list should
 * stop there, not reappear at the top having lost their place. `null` at the ends
 * also means the caller does no work — no refocus, no scroll — when nothing moves.
 *
 * A negative `current` means no row holds the cursor yet, so `j` starts at the top
 * of the list and `k` at the bottom, which is where each key is reaching from.
 */
export function nextCursorIndex(
  current: number,
  count: number,
  direction: CursorDirection,
): number | null {
  if (count <= 0) return null;
  if (current < 0) return direction === "next" ? 0 : count - 1;

  const next = direction === "next" ? current + 1 : current - 1;
  if (next < 0 || next >= count) return null;
  return next;
}
