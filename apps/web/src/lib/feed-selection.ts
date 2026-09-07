/**
 * Checkbox algebra for a two-level list of feeds: groups of entries, where a
 * group header selects or clears its whole group and shows a mixed state in
 * between.
 *
 * OPML import and onboarding both present that shape — categories of feeds from
 * a file, packs of feeds from the curated manifest — so they share one selection
 * model rather than two that drift. Nothing here knows what a group is called or
 * where its entries came from; it only needs their counts.
 */
export type SelectionGroup = { entries: readonly unknown[] };

/**
 * A row's identity is its position in the list, not its URL: the same URL
 * legitimately appears more than once in a file, and each occurrence is its
 * own checkbox.
 */
export function entryKey(groupIndex: number, entryIndex: number): string {
  return `${groupIndex}:${entryIndex}`;
}

export function groupKeys(
  groups: readonly SelectionGroup[],
  groupIndex: number,
): string[] {
  return (groups[groupIndex]?.entries ?? []).map((_entry, entryIndex) =>
    entryKey(groupIndex, entryIndex),
  );
}

export function toggleEntry(
  selection: ReadonlySet<string>,
  key: string,
): Set<string> {
  const next = new Set(selection);
  if (!next.delete(key)) next.add(key);
  return next;
}

export function toggleGroup(
  selection: ReadonlySet<string>,
  groups: readonly SelectionGroup[],
  groupIndex: number,
): Set<string> {
  const next = new Set(selection);
  const keys = groupKeys(groups, groupIndex);
  const selectAll =
    groupSelectionState(selection, groups, groupIndex) !== "all";
  for (const key of keys) {
    if (selectAll) next.add(key);
    else next.delete(key);
  }
  return next;
}

export function groupSelectionState(
  selection: ReadonlySet<string>,
  groups: readonly SelectionGroup[],
  groupIndex: number,
): "all" | "some" | "none" {
  const keys = groupKeys(groups, groupIndex);
  const selected = keys.filter((key) => selection.has(key)).length;
  if (selected === 0) return "none";
  return selected === keys.length ? "all" : "some";
}

export function chunkEntries<T>(entries: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < entries.length; index += size) {
    chunks.push(entries.slice(index, index + size));
  }
  return chunks;
}
