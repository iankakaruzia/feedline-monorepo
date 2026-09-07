/** What `opml.export` hands back, minus the file body. */
export type OpmlExportSummary = {
  filename: string;
  feedCount: number;
  categoryCount: number;
};

const OPML_MIME_TYPE = "text/x-opml;charset=utf-8";

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Announced in a live region after the download, so a reader who cannot see
 * the browser's download shelf still learns the file arrived and what is in it.
 */
export function exportedFileMessage(summary: OpmlExportSummary): string {
  const feeds = plural(summary.feedCount, "feed", "feeds");
  if (summary.categoryCount === 0) {
    return `Downloaded ${summary.filename} with ${feeds}.`;
  }
  const categories = plural(summary.categoryCount, "category", "categories");
  return `Downloaded ${summary.filename} with ${feeds} across ${categories}.`;
}

/**
 * The file arrives over tRPC because the SPA and the API are separate
 * origins, so an ordinary link would carry no session. The browser turns the
 * response into a download instead.
 */
export function downloadOpml(filename: string, content: string): void {
  const url = URL.createObjectURL(
    new Blob([content], { type: OPML_MIME_TYPE }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
