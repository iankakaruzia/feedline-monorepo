import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  applyCategoryOrder,
  applyPreferencePatch,
  type PreferenceStatus,
  preferenceStatusMessage,
} from "@/lib/preferences";

const TIME_ZONE_OPTIONS = ["UTC", ...Intl.supportedValuesOf("timeZone")];

import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/dashboard")({
  component: RouteComponent,
});

function RouteComponent() {
  const { session } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const preferences = useQuery(trpc.preferences.get.queryOptions());
  const [status, setStatus] = useState<PreferenceStatus | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const sourceId = useRef(globalThis.crypto.randomUUID()).current;

  const privateData = useQuery(trpc.privateData.queryOptions());

  useEffect(() => {
    const ownerId = session.data?.user.id;
    if (!ownerId || typeof BroadcastChannel === "undefined") return;

    const channel = new BroadcastChannel(`feedline-preferences:${ownerId}`);
    channel.onmessage = (event) => {
      if (event.data?.sourceId === sourceId) return;
      setStatus("conflict");
      void queryClient.invalidateQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
    };

    return () => channel.close();
  }, [queryClient, session.data?.user.id, sourceId]);

  const updateOptions = trpc.preferences.update.mutationOptions();
  const updateMutation = useMutation({
    mutationKey: updateOptions.mutationKey,
    mutationFn: updateOptions.mutationFn,
    onMutate: async (input) => {
      setStatus("saving");
      await queryClient.cancelQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
      const previous = queryClient.getQueryData(
        trpc.preferences.get.queryKey(),
      );
      if (previous) {
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          applyPreferencePatch(previous, input),
        );
      }
      return { previous };
    },
    onError: (error, input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          context.previous,
        );
      }

      if (isPreferenceConflict(error)) {
        setRetry(null);
        setStatus("conflict");
        void queryClient.invalidateQueries({
          queryKey: trpc.preferences.get.queryKey(),
        });
        return;
      }
      setRetry(() => () => updateMutation.mutate(input));
      setStatus("rolledBack");
      void queryClient.invalidateQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData(trpc.preferences.get.queryKey(), snapshot);
      setRetry(null);
      setStatus("saved");
      announcePreferenceChange(session.data?.user.id, sourceId);
    },
  });

  const reorderOptions = trpc.preferences.reorderCategories.mutationOptions();
  const reorderMutation = useMutation({
    mutationKey: reorderOptions.mutationKey,
    mutationFn: reorderOptions.mutationFn,
    onMutate: async (input) => {
      setStatus("saving");
      await queryClient.cancelQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
      const previous = queryClient.getQueryData(
        trpc.preferences.get.queryKey(),
      );
      if (previous) {
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          applyCategoryOrder(previous, input.orderedCategoryIds),
        );
      }
      return { previous };
    },
    onError: (error, input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          context.previous,
        );
      }
      if (isPreferenceConflict(error)) {
        setRetry(null);
        setStatus("conflict");
        void queryClient.invalidateQueries({
          queryKey: trpc.preferences.get.queryKey(),
        });
        return;
      }
      setRetry(() => () => reorderMutation.mutate(input));
      setStatus("rolledBack");
      void queryClient.invalidateQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData(trpc.preferences.get.queryKey(), snapshot);
      setRetry(null);
      setStatus("saved");
      announcePreferenceChange(session.data?.user.id, sourceId);
    },
  });

  const isSaving = updateMutation.isPending || reorderMutation.isPending;

  const updatePreference = (patch: {
    layout?: "comfortable" | "compact" | "split";
    refreshInterval?: 0 | 900 | 1800 | 3600;
    timezone?: string;
  }) => {
    const revision = preferences.data?.revision;
    if (revision === undefined || isSaving) return;
    updateMutation.mutate({ revision, ...patch });
  };

  const moveCategory = (categoryId: string, direction: -1 | 1) => {
    const snapshot = preferences.data;
    if (!snapshot || isSaving) return;
    const index = snapshot.categories.findIndex(
      (category) => category.id === categoryId,
    );
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= snapshot.categories.length) {
      return;
    }
    const orderedCategoryIds = snapshot.categories.map(
      (category) => category.id,
    );
    [orderedCategoryIds[index], orderedCategoryIds[nextIndex]] = [
      orderedCategoryIds[nextIndex],
      orderedCategoryIds[index],
    ];
    reorderMutation.mutate({
      revision: snapshot.revision,
      orderedCategoryIds,
    });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <header>
        <h1 className="font-semibold text-2xl">Dashboard</h1>
        <p className="text-muted-foreground">
          Welcome {session.data?.user.name}. Your preferences sync across
          devices.
        </p>
        <p className="sr-only" aria-live="polite" role="status">
          {status ? preferenceStatusMessage(status) : ""}
        </p>
      </header>

      <section
        className="space-y-5 rounded-lg border p-5"
        aria-labelledby="preferences-title"
      >
        <div>
          <h2 id="preferences-title" className="font-medium text-lg">
            Reading preferences
          </h2>
          <p className="text-muted-foreground text-sm">
            Changes save immediately and remain available after you reload.
          </p>
        </div>

        {preferences.isPending ? <p>Loading preferences...</p> : null}
        {preferences.error ? (
          <p role="alert">Unable to load preferences. Try again.</p>
        ) : null}
        {preferences.data ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm">
              Layout
              <select
                className="rounded-md border bg-background px-3 py-2"
                value={preferences.data.layout}
                disabled={isSaving}
                onChange={(event) =>
                  updatePreference({
                    layout: event.target.value as
                      | "comfortable"
                      | "compact"
                      | "split",
                  })
                }
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
                <option value="split">Split</option>
              </select>
            </label>
            <label className="grid gap-2 text-sm">
              Refresh interval
              <select
                className="rounded-md border bg-background px-3 py-2"
                value={preferences.data.refreshInterval}
                disabled={isSaving}
                onChange={(event) =>
                  updatePreference({
                    refreshInterval: Number(event.target.value) as
                      | 0
                      | 900
                      | 1800
                      | 3600,
                  })
                }
              >
                <option value="0">Manual only</option>
                <option value="900">Every 15 minutes</option>
                <option value="1800">Every 30 minutes</option>
                <option value="3600">Every hour</option>
              </select>
            </label>
            <label className="grid gap-2 text-sm">
              Timezone
              <select
                className="rounded-md border bg-background px-3 py-2"
                value={preferences.data.timezone}
                disabled={isSaving}
                onChange={(event) =>
                  updatePreference({ timezone: event.target.value })
                }
              >
                {[
                  ...new Set([preferences.data.timezone, ...TIME_ZONE_OPTIONS]),
                ].map((timezone) => (
                  <option key={timezone} value={timezone}>
                    {timezone}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        {preferences.data?.categories.length ? (
          <div className="space-y-2">
            <h3 className="font-medium text-sm">Category order</h3>
            <ol className="space-y-2" aria-label="Category order">
              {preferences.data.categories.map((category, index) => (
                <li
                  className="flex items-center justify-between rounded-md border px-3 py-2"
                  key={category.id}
                >
                  <span>{category.name}</span>
                  <span className="flex gap-2">
                    <button
                      className="rounded border px-2 py-1 text-sm disabled:opacity-50"
                      type="button"
                      disabled={index === 0 || isSaving}
                      onClick={() => moveCategory(category.id, -1)}
                    >
                      Move up
                    </button>
                    <button
                      className="rounded border px-2 py-1 text-sm disabled:opacity-50"
                      type="button"
                      disabled={
                        index === preferences.data.categories.length - 1 ||
                        isSaving
                      }
                      onClick={() => moveCategory(category.id, 1)}
                    >
                      Move down
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {status === "rolledBack" ? (
          <button
            className="rounded-md border px-3 py-2 text-sm"
            type="button"
            onClick={() => retry?.()}
          >
            Retry save
          </button>
        ) : null}
      </section>

      <p className="text-muted-foreground text-sm">
        {privateData.data?.message}
      </p>
    </div>
  );
}

function announcePreferenceChange(
  ownerId: string | undefined,
  sourceId: string,
) {
  if (!ownerId || typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(`feedline-preferences:${ownerId}`);
  channel.postMessage({ sourceId, type: "preferences-updated" });
  channel.close();
}

function isPreferenceConflict(error: unknown) {
  if (!error || typeof error !== "object" || !("data" in error)) {
    return false;
  }
  const data = (error as { data?: { code?: unknown } }).data;
  return data?.code === "CONFLICT";
}
