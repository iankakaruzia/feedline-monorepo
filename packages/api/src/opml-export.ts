import {
  type OpmlExportCategory,
  serializeOpml,
} from "@feedline-monorepo/feed-ingestion";

/** One row of `feedRepository.listSubscriptionsForExport`. */
export type OpmlExportRow = {
  title: string;
  customTitle: string | null;
  canonicalUrl: string;
  siteUrl: string | null;
  description: string | null;
  categoryName: string | null;
  categoryPosition: number | null;
};

export type OpmlExport = {
  filename: string;
  content: string;
  feedCount: number;
  /** Named categories only — Uncategorized is an absence, not a category. */
  categoryCount: number;
};

const DOCUMENT_TITLE = "Feedline Subscriptions";

/**
 * ASCII, no spaces, dated in UTC — the same file name whatever the reader's
 * operating system does with the one it is handed.
 */
function exportFilename(now: Date): string {
  return `feedline-subscriptions-${now.toISOString().slice(0, 10)}.opml`;
}

/**
 * A feed's own title can be blank in the wild, and a reader can save a blank
 * custom title, so the URL is the last name that always exists.
 */
function feedTitle(row: OpmlExportRow): string {
  return row.customTitle?.trim() || row.title.trim() || row.canonicalUrl;
}

/**
 * Turns the export rows into the OPML file the reader downloads.
 *
 * Grouping preserves the order the rows arrived in — the repository has
 * already sorted them by the owner's own category order with uncategorized
 * feeds last — so the file reads the way the sidebar does.
 */
export function buildOpmlExport(input: {
  rows: readonly OpmlExportRow[];
  now: Date;
}): OpmlExport {
  const categories = new Map<string | null, OpmlExportCategory>();

  for (const row of input.rows) {
    let group = categories.get(row.categoryName);
    if (!group) {
      group = { name: row.categoryName, feeds: [] };
      categories.set(row.categoryName, group);
    }
    group.feeds.push({
      title: feedTitle(row),
      feedUrl: row.canonicalUrl,
      siteUrl: row.siteUrl,
      description: row.description,
    });
  }

  const content = serializeOpml({
    title: DOCUMENT_TITLE,
    dateCreated: input.now,
    categories: [...categories.values()],
  });

  return {
    filename: exportFilename(input.now),
    content,
    feedCount: input.rows.length,
    categoryCount: [...categories.keys()].filter((name) => name !== null)
      .length,
  };
}
