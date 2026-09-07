import { OPML_MAX_BYTES } from "@feedline-monorepo/feed-ingestion/opml-limits";
import { Button } from "@feedline-monorepo/ui/components/button";
import { Checkbox } from "@feedline-monorepo/ui/components/checkbox";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, MinusCircle, Upload } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { getGuestPresentation } from "@/lib/guest-presentation";
import {
  chunkEntries,
  entryKey,
  groupSelectionState,
  IMPORT_CHUNK_SIZE,
  importProgressMessage,
  initialSelection,
  type OpmlImportOutcome,
  type OpmlImportReport,
  type OpmlPreviewGroup,
  selectedEntries,
  summarizeOutcomes,
  toggleEntry,
  toggleGroup,
} from "@/lib/opml-import";
import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/feeds/import")({
  component: RouteComponent,
});

type PreviewSummary = {
  totalEntries: number;
  uniqueEntries: number;
  alreadySubscribed: number;
  duplicatesInFile: number;
  invalidUrlCount: number;
};

type Preview = { groups: OpmlPreviewGroup[]; summary: PreviewSummary };

function RouteComponent() {
  const { session } = Route.useRouteContext();
  if (!session.data) return null;

  return getGuestPresentation(session.data.user).isGuest ? (
    <GuestNotice />
  ) : (
    <ImportView />
  );
}

function GuestNotice() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <header>
        <h1 className="font-semibold text-2xl">Import subscriptions</h1>
      </header>
      <section className="space-y-3 rounded-lg border p-5">
        <p>
          Importing feeds needs an account. Guest sessions read the curated
          collection and are cleared when the browser closes.
        </p>
        <Link className="underline underline-offset-4" to="/feeds">
          Back to feeds
        </Link>
      </section>
    </div>
  );
}

function ImportView() {
  const queryClient = useQueryClient();
  const fileInputId = useId();
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [report, setReport] = useState<OpmlImportReport | null>(null);

  // Exactly one step renders at a time. Importing has to be its own step, not
  // an overlay on the preview, or the Import button stays live under it and a
  // second click starts a concurrent run.
  const step = report
    ? "report"
    : progress
      ? "importing"
      : preview
        ? "preview"
        : "choose";

  // Each step replaces the page's content, so send focus to the new heading
  // rather than leaving it on a control that no longer exists.
  useEffect(() => {
    if (step !== "choose") headingRef.current?.focus();
  }, [step]);

  const previewOptions = trpc.opml.preview.mutationOptions();
  const previewMutation = useMutation({
    mutationKey: previewOptions.mutationKey,
    mutationFn: previewOptions.mutationFn,
    onError: (mutationError) => setError(mutationError.message),
    onSuccess: (result) => {
      setPreview(result);
      setSelection(initialSelection(result.groups));
    },
  });

  const importOptions = trpc.opml.importChunk.mutationOptions();
  const importChunk = useMutation({
    mutationKey: importOptions.mutationKey,
    mutationFn: importOptions.mutationFn,
  });

  const selected = preview ? selectedEntries(selection, preview.groups) : [];

  async function handleFile(file: File) {
    setError(null);
    setFileName(file.name);
    if (file.size > OPML_MAX_BYTES) {
      setError(
        `That file is ${formatBytes(file.size)}. Choose an OPML file under ${formatBytes(OPML_MAX_BYTES)}.`,
      );
      return;
    }
    let content: string;
    try {
      content = await file.text();
    } catch {
      // The picker hands back a handle, not the bytes; the file can be gone or
      // unreadable by the time it is opened.
      setError("That file could not be read. Choose it again.");
      return;
    }
    previewMutation.mutate({ content });
  }

  async function runImport() {
    const entries = selected;
    if (entries.length === 0) return;

    setError(null);
    setProgress({ completed: 0, total: entries.length });

    const outcomes: OpmlImportOutcome[] = [];
    for (const chunk of chunkEntries(entries, IMPORT_CHUNK_SIZE)) {
      try {
        const result = await importChunk.mutateAsync({ entries: chunk });
        outcomes.push(...result.outcomes);
      } catch {
        // A whole chunk failing is a transport problem, not a feed problem.
        for (const entry of chunk) {
          outcomes.push({
            feedUrl: entry.feedUrl,
            status: "failed",
            code: "request_failed",
            message: "This feed could not be reached. Try importing it again.",
          });
        }
      }
      setProgress({ completed: outcomes.length, total: entries.length });
    }

    setReport(summarizeOutcomes(outcomes));
    for (const queryKey of [
      trpc.ingestion.subscriptions.queryKey(),
      trpc.ingestion.navigation.queryKey(),
      trpc.preferences.get.queryKey(),
    ]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <header className="space-y-1">
        <p className="text-muted-foreground text-sm">
          <Link className="underline underline-offset-4" to="/feeds">
            Feeds
          </Link>
        </p>
        <h1 className="font-semibold text-2xl">Import subscriptions</h1>
        <p className="text-muted-foreground">
          Bring your feeds over from another reader with an OPML file. Nothing
          is saved until you choose what to import.
        </p>
      </header>

      {step === "choose" ? (
        <section
          aria-labelledby="opml-choose-title"
          className="space-y-5 rounded-lg border p-5"
        >
          <div>
            <h2 className="font-medium text-lg" id="opml-choose-title">
              Choose a file
            </h2>
            <p className="text-muted-foreground text-sm">
              Most readers export OPML from their settings. Files up to{" "}
              {formatBytes(OPML_MAX_BYTES)} are accepted.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 border border-input bg-background px-4 font-medium text-sm hover:bg-muted"
              htmlFor={fileInputId}
            >
              <Upload aria-hidden="true" className="size-4" />
              Choose OPML file
            </label>
            <input
              accept=".opml,.xml,text/xml,application/xml,text/x-opml"
              className="sr-only"
              disabled={previewMutation.isPending}
              id={fileInputId}
              onChange={(event) => {
                const file = event.target.files?.[0];
                // Clear the value so re-picking the same file still fires.
                event.target.value = "";
                if (file) void handleFile(file);
              }}
              type="file"
            />
            {fileName ? (
              <span className="text-muted-foreground text-sm">{fileName}</span>
            ) : null}
          </div>

          {previewMutation.isPending ? (
            <p aria-live="polite" role="status">
              Reading {fileName}…
            </p>
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
        </section>
      ) : null}

      {step === "preview" && preview ? (
        <section
          aria-labelledby="opml-preview-title"
          className="space-y-5 rounded-lg border p-5"
        >
          <div>
            <h2
              className="font-medium text-lg"
              id="opml-preview-title"
              ref={headingRef}
              tabIndex={-1}
            >
              Review {fileName}
            </h2>
            <p className="text-muted-foreground text-sm">
              {describeSummary(preview.summary)}
            </p>
          </div>

          {preview.groups.length === 0 ? (
            <div className="grid min-h-40 place-items-center border border-dashed p-6 text-center">
              <div className="max-w-sm">
                <h3 className="font-medium">No feeds in this file</h3>
                <p className="mt-2 text-muted-foreground text-sm leading-relaxed">
                  The file parsed correctly but lists no feed URLs. Export it
                  again from your other reader, or add a feed by URL instead.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {preview.groups.map((group, groupIndex) => {
                const state = groupSelectionState(
                  selection,
                  preview.groups,
                  groupIndex,
                );
                const label = group.categoryName ?? "Uncategorized";
                return (
                  <section aria-label={label} className="border" key={label}>
                    <div className="flex items-center gap-3 border-b bg-muted/40 px-3 py-2">
                      <Checkbox
                        aria-label={`Select every feed in ${label}`}
                        checked={state === "all"}
                        indeterminate={state === "some"}
                        onCheckedChange={() =>
                          setSelection((current) =>
                            toggleGroup(current, preview.groups, groupIndex),
                          )
                        }
                      />
                      <h3 className="font-medium text-sm">{label}</h3>
                      <span className="text-muted-foreground text-xs">
                        {group.entries.length}{" "}
                        {group.entries.length === 1 ? "feed" : "feeds"}
                      </span>
                    </div>
                    <ul>
                      {group.entries.map((entry, entryIndex) => {
                        const key = entryKey(groupIndex, entryIndex);
                        return (
                          <li
                            className="flex items-start gap-3 border-b px-3 py-2 last:border-b-0"
                            key={key}
                          >
                            <Checkbox
                              aria-label={`Import ${entry.title ?? entry.feedUrl}`}
                              checked={selection.has(key)}
                              className="mt-1"
                              onCheckedChange={() =>
                                setSelection((current) =>
                                  toggleEntry(current, key),
                                )
                              }
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium text-sm">
                                {entry.title ?? entry.feedUrl}
                              </p>
                              <p className="truncate text-muted-foreground text-xs">
                                {entry.feedUrl}
                              </p>
                            </div>
                            <StatusChip status={entry.status} />
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={selected.length === 0}
              onClick={() => void runImport()}
              size="lg"
              type="button"
            >
              {selected.length === 1
                ? "Import 1 feed"
                : `Import ${selected.length} feeds`}
            </Button>
            <Button render={<Link to="/feeds" />} size="lg" variant="outline">
              Cancel
            </Button>
          </div>
          {error ? <p role="alert">{error}</p> : null}
        </section>
      ) : null}

      {step === "importing" && progress ? (
        <section
          aria-busy="true"
          aria-labelledby="opml-importing-title"
          className="space-y-4 rounded-lg border p-5"
        >
          <h2
            className="font-medium text-lg"
            id="opml-importing-title"
            ref={headingRef}
            tabIndex={-1}
          >
            Importing feeds
          </h2>
          <p className="text-muted-foreground text-sm">
            Each feed is checked before it is saved. This can take a moment.
          </p>
          <progress
            className="w-full"
            max={progress.total}
            value={progress.completed}
          >
            {progress.completed} of {progress.total}
          </progress>
          <p aria-live="polite" className="sr-only" role="status">
            {importProgressMessage(progress.completed, progress.total)}
          </p>
          <p className="text-sm">
            {progress.completed} of {progress.total} checked
          </p>
        </section>
      ) : null}

      {report ? (
        <section
          aria-labelledby="opml-report-title"
          className="space-y-5 rounded-lg border p-5"
        >
          <div>
            <h2
              className="font-medium text-lg"
              id="opml-report-title"
              ref={headingRef}
              tabIndex={-1}
            >
              Import finished
            </h2>
            <p
              aria-live="polite"
              className="text-muted-foreground text-sm"
              role="status"
            >
              {report.added.length} added, {report.duplicates.length} skipped as
              duplicates, {report.failed.length} could not be imported.
            </p>
          </div>

          <ReportSection
            emptyLabel={null}
            items={report.added.map((item) => ({
              key: item.feedUrl,
              primary: item.title,
              secondary: item.feedUrl,
            }))}
            title="Added"
            tone="added"
          />
          <ReportSection
            emptyLabel={null}
            items={report.duplicates.map((feedUrl) => ({
              key: feedUrl,
              primary: feedUrl,
              secondary: "Already in your feeds",
            }))}
            title="Skipped"
            tone="skipped"
          />
          <ReportSection
            emptyLabel={null}
            items={report.failed.map((item) => ({
              key: item.feedUrl,
              primary: item.feedUrl,
              secondary: item.message,
            }))}
            title="Not imported"
            tone="failed"
          />

          <div className="flex flex-wrap gap-3">
            <Button render={<Link to="/feeds" />} size="lg">
              Back to feeds
            </Button>
            <Button
              onClick={() => {
                setReport(null);
                setPreview(null);
                setProgress(null);
                setFileName(null);
                setSelection(new Set());
              }}
              size="lg"
              variant="outline"
              type="button"
            >
              Import another file
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function StatusChip({
  status,
}: {
  status: OpmlPreviewGroup["entries"][number]["status"];
}) {
  if (status === "new") return null;

  const label =
    status === "already-subscribed"
      ? "Already subscribed"
      : "Repeated in this file";

  return (
    <span className="inline-flex shrink-0 items-center gap-1 border px-2 py-0.5 text-muted-foreground text-xs">
      <MinusCircle aria-hidden="true" className="size-3" />
      {label}
    </span>
  );
}

function ReportSection({
  items,
  title,
  tone,
}: {
  emptyLabel: string | null;
  items: Array<{ key: string; primary: string; secondary: string }>;
  title: string;
  tone: "added" | "skipped" | "failed";
}) {
  if (items.length === 0) return null;

  const Icon =
    tone === "added"
      ? CheckCircle2
      : tone === "failed"
        ? AlertCircle
        : MinusCircle;

  return (
    <section aria-labelledby={`opml-report-${tone}`} className="space-y-2">
      <h3
        className="flex items-center gap-2 font-medium text-sm"
        id={`opml-report-${tone}`}
      >
        <Icon aria-hidden="true" className="size-4" />
        {title} ({items.length})
      </h3>
      <ul className="border">
        {items.map((item) => (
          <li className="border-b px-3 py-2 last:border-b-0" key={item.key}>
            <p className="truncate text-sm">{item.primary}</p>
            <p className="truncate text-muted-foreground text-xs">
              {item.secondary}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function describeSummary(summary: PreviewSummary): string {
  const parts = [
    `${summary.totalEntries} ${summary.totalEntries === 1 ? "entry" : "entries"}`,
    `${summary.uniqueEntries} unique`,
  ];
  if (summary.alreadySubscribed > 0) {
    parts.push(`${summary.alreadySubscribed} already subscribed`);
  }
  if (summary.duplicatesInFile > 0) {
    parts.push(`${summary.duplicatesInFile} repeated in the file`);
  }
  if (summary.invalidUrlCount > 0) {
    parts.push(`${summary.invalidUrlCount} with an unusable URL`);
  }
  return `${parts.join(", ")}. Duplicates start unchecked.`;
}

function formatBytes(bytes: number): string {
  const megabytes = bytes / 1_048_576;
  return megabytes >= 1
    ? `${Number(megabytes.toFixed(1))} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
