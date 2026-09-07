import type {
  OpmlImportOutcome,
  OpmlPreviewEntry,
  OpmlPreviewGroup,
} from "@feedline-monorepo/api/opml-import";

export type { OpmlImportOutcome, OpmlPreviewEntry, OpmlPreviewGroup };

/** Feeds sent per import request; the server accepts up to eight. */
export const IMPORT_CHUNK_SIZE = 4;

/**
 * A row's identity is its position in the preview, not its URL: the same URL
 * legitimately appears more than once in a file, and each occurrence is its
 * own checkbox.
 */
export function entryKey(groupIndex: number, entryIndex: number): string {
  return `${groupIndex}:${entryIndex}`;
}

export function initialSelection(groups: OpmlPreviewGroup[]): Set<string> {
  const selection = new Set<string>();
  groups.forEach((group, groupIndex) => {
    group.entries.forEach((entry, entryIndex) => {
      if (entry.status === "new")
        selection.add(entryKey(groupIndex, entryIndex));
    });
  });
  return selection;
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
  groups: OpmlPreviewGroup[],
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
  groups: OpmlPreviewGroup[],
  groupIndex: number,
): "all" | "some" | "none" {
  const keys = groupKeys(groups, groupIndex);
  const selected = keys.filter((key) => selection.has(key)).length;
  if (selected === 0) return "none";
  return selected === keys.length ? "all" : "some";
}

export function selectedEntries(
  selection: ReadonlySet<string>,
  groups: OpmlPreviewGroup[],
): Array<{ feedUrl: string; categoryName: string | null }> {
  const entries: Array<{ feedUrl: string; categoryName: string | null }> = [];
  groups.forEach((group, groupIndex) => {
    group.entries.forEach((entry, entryIndex) => {
      if (!selection.has(entryKey(groupIndex, entryIndex))) return;
      entries.push({
        feedUrl: entry.feedUrl,
        categoryName: group.categoryName,
      });
    });
  });
  return entries;
}

export function chunkEntries<T>(entries: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < entries.length; index += size) {
    chunks.push(entries.slice(index, index + size));
  }
  return chunks;
}

export type OpmlImportReport = {
  added: Array<{ feedUrl: string; title: string }>;
  duplicates: string[];
  failed: Array<{ feedUrl: string; message: string }>;
};

const RATE_LIMITED_MESSAGE =
  "The feed service was busy. Try this feed again later.";

export function summarizeOutcomes(
  outcomes: readonly OpmlImportOutcome[],
): OpmlImportReport {
  const report: OpmlImportReport = { added: [], duplicates: [], failed: [] };
  for (const outcome of outcomes) {
    if (outcome.status === "added") {
      report.added.push({ feedUrl: outcome.feedUrl, title: outcome.title });
    } else if (outcome.status === "duplicate") {
      report.duplicates.push(outcome.feedUrl);
    } else if (outcome.status === "rate-limited") {
      report.failed.push({
        feedUrl: outcome.feedUrl,
        message: RATE_LIMITED_MESSAGE,
      });
    } else {
      report.failed.push({
        feedUrl: outcome.feedUrl,
        message: outcome.message,
      });
    }
  }
  return report;
}

export function importProgressMessage(
  completed: number,
  total: number,
): string {
  return completed >= total
    ? `Finished importing ${total} feeds`
    : `Imported ${completed} of ${total} feeds`;
}

function groupKeys(groups: OpmlPreviewGroup[], groupIndex: number): string[] {
  return (groups[groupIndex]?.entries ?? []).map((_entry, entryIndex) =>
    entryKey(groupIndex, entryIndex),
  );
}
