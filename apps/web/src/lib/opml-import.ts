import type {
  OpmlImportOutcome,
  OpmlPreviewEntry,
  OpmlPreviewGroup,
} from "@feedline-monorepo/api/opml-import";

import { entryKey } from "./feed-selection";

// The group/entry checkbox algebra is shared with onboarding's starter packs.
// It is re-exported here so this module stays the single import for the OPML
// screen.
export {
  chunkEntries,
  entryKey,
  groupSelectionState,
  toggleEntry,
  toggleGroup,
} from "./feed-selection";
export type { OpmlImportOutcome, OpmlPreviewEntry, OpmlPreviewGroup };

/** Feeds sent per import request; the server accepts up to eight. */
export const IMPORT_CHUNK_SIZE = 4;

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
