import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { downloadOpml, exportedFileMessage } from "@/lib/opml-export";
import { trpcClient } from "@/utils/trpc";

/**
 * Downloads the reader's subscriptions as OPML.
 *
 * Renders nothing until there is something to export — an account following
 * no feeds is offered starter packs and import on the same screen, which is
 * a more useful answer than a file with an empty body.
 *
 * The request goes through the vanilla client rather than the query cache:
 * a download is a one-off, a cached copy would go stale the moment a feed is
 * added, and a cached query would also raise the global error toast on top of
 * the message shown here.
 */
export function ExportOpmlButton({
  subscriptionCount,
}: {
  subscriptionCount: number | undefined;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const exportMutation = useMutation({
    mutationFn: () => trpcClient.opml.export.query(),
    onMutate: () => {
      setMessage(null);
      setError(null);
    },
    onSuccess: (result) => {
      downloadOpml(result.filename, result.content);
      setMessage(exportedFileMessage(result));
    },
    onError: (mutationError) => {
      setError(mutationError.message);
    },
  });

  if (!subscriptionCount) return null;

  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-sm">
        Taking your list elsewhere? Export every feed you follow as an OPML
        file, categories included.
      </p>
      <button
        className="inline-flex min-h-11 min-w-11 touch-manipulation items-center justify-center rounded-md border px-3 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
        disabled={exportMutation.isPending}
        onClick={() => exportMutation.mutate()}
        type="button"
      >
        Export OPML
      </button>
      {/* The button keeps one name so it is never renamed under the pointer
          or the cursor; progress and completion are announced here instead. */}
      <p aria-live="polite" className="text-sm" role="status">
        {exportMutation.isPending
          ? "Preparing your subscription file…"
          : (message ?? "")}
      </p>
      {error ? (
        <p role="alert">Unable to export your subscriptions. {error}</p>
      ) : null}
    </div>
  );
}
