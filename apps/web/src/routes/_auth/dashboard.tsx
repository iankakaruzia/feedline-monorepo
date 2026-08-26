import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  applyCategoryOrder,
  applyPreferencePatch,
  categoryValidationMessage,
  clearCategoryError,
  insertCategoryOptimistically,
  isExternalPreferenceUpdate,
  type PreferenceStatus,
  preferenceStatusMessage,
  removeCategoryOptimistically,
  renameCategoryOptimistically,
  restoreCategoryOptimistically,
} from "@/lib/preferences";
import { retryStatusMessage } from "@/lib/refresh-status";
import {
  optimisticallyAssignCategory,
  optimisticallyRemoveSubscription,
  optimisticallyUpdateSubscription,
} from "@/lib/subscriptions";
import { scheduleUndoExpiration } from "@/lib/undo";

const TIME_ZONE_OPTIONS = ["UTC", ...Intl.supportedValuesOf("timeZone")];

import { trpc } from "@/utils/trpc";

export const Route = createFileRoute("/_auth/dashboard")({
  component: RouteComponent,
});

function CountLabel({
  name,
  itemCount,
  unreadCount,
}: {
  name: string;
  itemCount: number;
  unreadCount: number;
}) {
  return (
    <span className="flex items-center justify-between gap-3 rounded-md px-2 py-1">
      <span className="truncate">{name}</span>
      <span className="sr-only">
        {itemCount} items, {unreadCount} unread
      </span>
      <span
        className="shrink-0 text-muted-foreground text-xs"
        aria-hidden="true"
      >
        {countLabel(itemCount)} items · {countLabel(unreadCount)} unread
      </span>
    </span>
  );
}

function countLabel(count: number) {
  return count > 99 ? "99+" : String(count);
}

function FeedHealth({
  health,
  lastSuccessfulFetchAt,
  errorCategory,
  likelyPermanentFailureAt,
}: {
  health: "active" | "stale" | "error";
  lastSuccessfulFetchAt: Date | string | null;
  errorCategory: string | null;
  likelyPermanentFailureAt: Date | string | null;
}) {
  const details =
    health === "active"
      ? { label: "Active", className: "text-emerald-600", Icon: CheckCircle2 }
      : health === "stale"
        ? { label: "Stale", className: "text-amber-600", Icon: TriangleAlert }
        : { label: "Error", className: "text-destructive", Icon: AlertCircle };
  const failure =
    health === "error"
      ? likelyPermanentFailureAt
        ? errorCategory === "not_found"
          ? "Permanent 404 failure. This feed may no longer be available."
          : "Permanent policy failure. Check the feed URL or access policy."
        : errorCategory === "timeout"
          ? "Temporary timeout. Automatic retry is scheduled."
          : errorCategory === "network"
            ? "Temporary network failure. Automatic retry is scheduled."
            : errorCategory === "server_error"
              ? "Temporary server error (5xx). Automatic retry is scheduled."
              : errorCategory === "rate_limited"
                ? "The feed asked us to slow down. Automatic retry is scheduled."
                : errorCategory === "malformed_feed"
                  ? "The feed response was malformed. Automatic retry is scheduled."
                  : "Temporary feed failure. Automatic retry is scheduled."
      : null;
  return (
    <div className="mt-2 grid gap-1 text-xs">
      <span
        className={`flex items-center gap-1 font-medium ${details.className}`}
      >
        <details.Icon aria-hidden="true" size={14} />
        <span>{details.label}</span>
      </span>
      <span className="text-muted-foreground">
        {lastSuccessfulFetchAt
          ? `Last successful fetch: ${formatDate(lastSuccessfulFetchAt)}`
          : "No successful fetch yet"}
      </span>
      {failure ? <span className="text-destructive">{failure}</span> : null}
    </div>
  );
}

function formatDate(value: Date | string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function RouteComponent() {
  const { session } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const preferences = useQuery(trpc.preferences.get.queryOptions());
  const [status, setStatus] = useState<PreferenceStatus | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [createName, setCreateName] = useState("");
  const [subscriptionUrl, setSubscriptionUrl] = useState("");
  const [subscriptionError, setSubscriptionError] = useState<string | null>(
    null,
  );
  const [subscriptionMessage, setSubscriptionMessage] = useState<string | null>(
    null,
  );
  const [retryingFeeds, setRetryingFeeds] = useState<Record<string, boolean>>(
    {},
  );
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [subscriptionEditError, setSubscriptionEditError] = useState<
    string | null
  >(null);
  const [subscriptionRemovalError, setSubscriptionRemovalError] = useState<
    string | null
  >(null);
  const [subscriptionNames, setSubscriptionNames] = useState<
    Record<string, string>
  >({});
  const [removeSubscriptionCandidate, setRemoveSubscriptionCandidate] =
    useState<{
      id: string;
      name: string;
    } | null>(null);
  const [renameNames, setRenameNames] = useState<Record<string, string>>({});
  const [categoryErrors, setCategoryErrors] = useState<Record<string, string>>(
    {},
  );
  const [deleteCandidate, setDeleteCandidate] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [undo, setUndo] = useState<{
    id: string;
    name: string;
    until: Date;
  } | null>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const removeSubscriptionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const undoButtonRef = useRef<HTMLButtonElement | null>(null);
  const categoryListRef = useRef<HTMLOListElement | null>(null);
  const feedListRef = useRef<HTMLUListElement | null>(null);
  const dialogCloseFocusRef = useRef<"trigger" | "undo" | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const subscriptionDialogRef = useRef<HTMLDivElement | null>(null);
  const subscriptionDialogCloseFocusRef = useRef(false);
  const undoCategoryRef = useRef<{
    id: string;
    name: string;
    position: number;
  } | null>(null);
  const sourceId = useRef(globalThis.crypto.randomUUID()).current;

  useEffect(() => {
    if (!undo) return;

    return scheduleUndoExpiration(undo.until, () => {
      setUndo(null);
      undoCategoryRef.current = null;
    });
  }, [undo]);

  const privateData = useQuery(trpc.privateData.queryOptions());
  const subscriptions = useQuery(trpc.ingestion.subscriptions.queryOptions());
  const navigation = useQuery(trpc.ingestion.navigation.queryOptions());
  const health = useQuery(trpc.ingestion.health.queryOptions());
  const subscriptionOptions = trpc.ingestion.subscribe.mutationOptions();
  const subscriptionMutation = useMutation({
    mutationKey: subscriptionOptions.mutationKey,
    mutationFn: subscriptionOptions.mutationFn,
    onMutate: () => {
      setSubscriptionError(null);
      setSubscriptionMessage(null);
    },
    onError: (error) => {
      setSubscriptionError(error.message);
    },
    onSuccess: (result) => {
      setSubscriptionUrl("");
      setSubscriptionMessage(
        result.status === "duplicate"
          ? `${result.title} is already in your feeds.`
          : `${result.title} was added to your feeds.`,
      );
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
  });

  const assignmentOptions = trpc.ingestion.assignCategory.mutationOptions();
  const assignmentMutation = useMutation({
    mutationKey: assignmentOptions.mutationKey,
    mutationFn: assignmentOptions.mutationFn,
    onMutate: async (input) => {
      setAssignmentError(null);
      await queryClient.cancelQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      const previous = queryClient.getQueryData(
        trpc.ingestion.subscriptions.queryKey(),
      );
      if (previous) {
        queryClient.setQueryData(
          trpc.ingestion.subscriptions.queryKey(),
          optimisticallyAssignCategory(
            previous,
            input.subscriptionId,
            input.categoryId,
          ),
        );
      }
      return { previous };
    },
    onError: (error, _input, context) => {
      setAssignmentError(error.message);
      if (context?.previous) {
        queryClient.setQueryData(
          trpc.ingestion.subscriptions.queryKey(),
          context.previous,
        );
      }
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData(trpc.ingestion.navigation.queryKey(), snapshot);
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
    },
  });

  const retryOptions = trpc.ingestion.retry.mutationOptions();
  const retryMutation = useMutation({
    mutationKey: retryOptions.mutationKey,
    mutationFn: retryOptions.mutationFn,
    onMutate: ({ subscriptionId }) => {
      setRetryingFeeds((current) => ({ ...current, [subscriptionId]: true }));
      setSubscriptionError(null);
      setSubscriptionMessage(null);
    },
    onSuccess: (result) => {
      setSubscriptionMessage(retryStatusMessage(result));
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.health.queryKey(),
      });
    },
    onError: (error) => {
      setSubscriptionError(`Unable to queue feed retry. ${error.message}`);
    },
    onSettled: (_data, _error, { subscriptionId }) => {
      setRetryingFeeds((current) => ({
        ...current,
        [subscriptionId]: false,
      }));
    },
  });

  const updateSubscriptionOptions =
    trpc.ingestion.updateSubscription.mutationOptions();
  const updateSubscriptionMutation = useMutation({
    mutationKey: updateSubscriptionOptions.mutationKey,
    mutationFn: updateSubscriptionOptions.mutationFn,
    onMutate: async (input) => {
      setSubscriptionEditError(null);
      setSubscriptionMessage(null);
      await queryClient.cancelQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      const previous = queryClient.getQueryData(
        trpc.ingestion.subscriptions.queryKey(),
      );
      if (previous) {
        queryClient.setQueryData(
          trpc.ingestion.subscriptions.queryKey(),
          optimisticallyUpdateSubscription(
            previous,
            input.subscriptionId,
            input.customTitle,
          ),
        );
      }
      return { previous };
    },
    onError: (error, input, context) => {
      setSubscriptionEditError(error.message);
      if (context?.previous) {
        queryClient.setQueryData(
          trpc.ingestion.subscriptions.queryKey(),
          context.previous,
        );
        const previousSubscription = context.previous.find(
          (subscription) => subscription.id === input.subscriptionId,
        );
        if (previousSubscription) {
          setSubscriptionNames((current) => ({
            ...current,
            [input.subscriptionId]: previousSubscription.customTitle ?? "",
          }));
        }
      }
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
    onSuccess: (_result, input) => {
      setSubscriptionNames((current) => ({
        ...current,
        [input.subscriptionId]: input.customTitle ?? "",
      }));
      setSubscriptionMessage("Feed subscription updated.");
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
  });

  const removeSubscriptionOptions =
    trpc.ingestion.removeSubscription.mutationOptions();
  const removeSubscriptionMutation = useMutation({
    mutationKey: removeSubscriptionOptions.mutationKey,
    mutationFn: removeSubscriptionOptions.mutationFn,
    onMutate: async (input) => {
      setSubscriptionRemovalError(null);
      setSubscriptionMessage(null);
      await queryClient.cancelQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      const previous = queryClient.getQueryData(
        trpc.ingestion.subscriptions.queryKey(),
      );
      if (previous) {
        queryClient.setQueryData(
          trpc.ingestion.subscriptions.queryKey(),
          optimisticallyRemoveSubscription(previous, input.subscriptionId),
        );
      }
      return { previous };
    },
    onError: (error, _input, context) => {
      setSubscriptionRemovalError(error.message);
      if (context?.previous) {
        queryClient.setQueryData(
          trpc.ingestion.subscriptions.queryKey(),
          context.previous,
        );
      }
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
    onSuccess: () => {
      setRemoveSubscriptionCandidate(null);
      subscriptionDialogCloseFocusRef.current = true;
      setSubscriptionMessage("Feed subscription removed.");
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.subscriptions.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
  });

  useEffect(() => {
    const ownerId = session.data?.user.id;
    if (!ownerId || typeof BroadcastChannel === "undefined") return;

    const channel = new BroadcastChannel(`feedline-preferences:${ownerId}`);
    channel.onmessage = (event) => {
      if (!isExternalPreferenceUpdate(event.data, sourceId)) return;
      setUndo(null);
      undoCategoryRef.current = null;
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

  const createOptions = trpc.preferences.createCategory.mutationOptions();
  const renameOptions = trpc.preferences.renameCategory.mutationOptions();
  const deleteOptions =
    trpc.preferences.requestDeleteCategory.mutationOptions();
  const undoOptions = trpc.preferences.undoDeleteCategory.mutationOptions();

  const createMutation = useMutation({
    mutationKey: createOptions.mutationKey,
    mutationFn: createOptions.mutationFn,
    onMutate: async (input) => {
      setStatus("saving");
      setCategoryErrors((current) => clearCategoryError(current, "create"));
      await queryClient.cancelQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
      const previous = queryClient.getQueryData(
        trpc.preferences.get.queryKey(),
      );
      if (previous) {
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          insertCategoryOptimistically(previous, {
            id: crypto.randomUUID(),
            name: input.name.trim(),
          }),
        );
      }
      return { previous };
    },
    onError: (error, input, context) => {
      if (context?.previous)
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          context.previous,
        );
      if (isPreferenceConflict(error)) {
        setRetry(null);
        setStatus("conflict");
      } else {
        setCategoryErrors((current) => ({
          ...current,
          create: categoryValidationMessage(error),
        }));
        setRetry(() => () => createMutation.mutate(input));
        setStatus(isCategoryValidation(error) ? "validation" : "rolledBack");
      }
      void queryClient.invalidateQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData(trpc.preferences.get.queryKey(), snapshot);
      setCreateName("");
      setRetry(null);
      setStatus("saved");
      announcePreferenceChange(session.data?.user.id, sourceId);
    },
  });

  const renameMutation = useMutation({
    mutationKey: renameOptions.mutationKey,
    mutationFn: renameOptions.mutationFn,
    onMutate: async (input) => {
      setStatus("saving");
      setCategoryErrors((current) =>
        clearCategoryError(current, input.categoryId),
      );
      await queryClient.cancelQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
      const previous = queryClient.getQueryData(
        trpc.preferences.get.queryKey(),
      );
      if (previous)
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          renameCategoryOptimistically(
            previous,
            input.categoryId,
            input.name.trim(),
          ),
        );
      return { previous };
    },
    onError: (error, input, context) => {
      if (context?.previous)
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          context.previous,
        );
      if (isPreferenceConflict(error)) {
        setRetry(null);
        setStatus("conflict");
      } else {
        setCategoryErrors((current) => ({
          ...current,
          [input.categoryId]: categoryValidationMessage(error),
        }));
        setRetry(() => () => renameMutation.mutate(input));
        setStatus(isCategoryValidation(error) ? "validation" : "rolledBack");
      }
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

  const deleteMutation = useMutation({
    mutationKey: deleteOptions.mutationKey,
    mutationFn: deleteOptions.mutationFn,
    onMutate: async (input) => {
      setStatus("saving");
      await queryClient.cancelQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
      const previous = queryClient.getQueryData(
        trpc.preferences.get.queryKey(),
      );
      undoCategoryRef.current =
        previous?.categories.find(
          (category) => category.id === input.categoryId,
        ) ?? null;
      if (previous)
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          removeCategoryOptimistically(previous, input.categoryId),
        );
      return { previous };
    },
    onError: (error, input, context) => {
      if (context?.previous)
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          context.previous,
        );
      setDeleteCandidate(null);
      dialogCloseFocusRef.current = "trigger";
      if (isPreferenceConflict(error)) {
        setRetry(null);
        setStatus("conflict");
      } else {
        setRetry(() => () => deleteMutation.mutate(input));
        setStatus("rolledBack");
      }
      void queryClient.invalidateQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
    },
    onSuccess: (result, input) => {
      queryClient.setQueryData(
        trpc.preferences.get.queryKey(),
        result.snapshot,
      );
      setDeleteCandidate(null);
      dialogCloseFocusRef.current = "undo";
      setUndo({
        id: input.categoryId,
        name: undoCategoryRef.current?.name ?? "Category",
        until: new Date(result.undoUntil),
      });
      setRetry(null);
      setStatus("deleteScheduled");
      announcePreferenceChange(session.data?.user.id, sourceId);
    },
  });

  const undoMutation = useMutation({
    mutationKey: undoOptions.mutationKey,
    mutationFn: undoOptions.mutationFn,
    onMutate: async () => {
      setStatus("saving");
      await queryClient.cancelQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
      const previous = queryClient.getQueryData(
        trpc.preferences.get.queryKey(),
      );
      if (previous && undoCategoryRef.current)
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          restoreCategoryOptimistically(previous, undoCategoryRef.current),
        );
      return { previous };
    },
    onError: (error, input, context) => {
      if (context?.previous)
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          context.previous,
        );
      setRetry(() => () => undoMutation.mutate(input));
      setStatus(isPreferenceConflict(error) ? "conflict" : "rolledBack");
      void queryClient.invalidateQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData(trpc.preferences.get.queryKey(), snapshot);
      setUndo(null);
      setRetry(null);
      setStatus("undoRestored");
      announcePreferenceChange(session.data?.user.id, sourceId);
    },
  });

  const isSaving =
    updateMutation.isPending ||
    reorderMutation.isPending ||
    createMutation.isPending ||
    renameMutation.isPending ||
    deleteMutation.isPending ||
    undoMutation.isPending ||
    assignmentMutation.isPending ||
    updateSubscriptionMutation.isPending ||
    removeSubscriptionMutation.isPending;

  useEffect(() => {
    if (deleteCandidate) {
      dialogRef.current?.focus();
      return;
    }
    if (removeSubscriptionCandidate) {
      subscriptionDialogRef.current?.focus();
      return;
    }
    const focusIntent = dialogCloseFocusRef.current;
    dialogCloseFocusRef.current = null;
    if (focusIntent === "undo" && undo) {
      undoButtonRef.current?.focus();
      return;
    }
    if (subscriptionDialogCloseFocusRef.current) {
      subscriptionDialogCloseFocusRef.current = false;
      if (removeSubscriptionTriggerRef.current?.isConnected) {
        removeSubscriptionTriggerRef.current.focus();
        return;
      }
      const nextFeedControl =
        feedListRef.current?.querySelector<HTMLButtonElement>(
          "button:not(:disabled)",
        );
      if (nextFeedControl) {
        nextFeedControl.focus();
        return;
      }
      document.getElementById("feed-url")?.focus();
      return;
    }
    if (deleteTriggerRef.current?.isConnected) {
      deleteTriggerRef.current.focus();
      return;
    }
    categoryListRef.current
      ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus();
  }, [deleteCandidate, removeSubscriptionCandidate, undo]);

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

  const submitCreate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!preferences.data || isSaving) return;
    createMutation.mutate({
      revision: preferences.data.revision,
      name: createName,
    });
  };

  const submitRename = (
    event: React.FormEvent<HTMLFormElement>,
    categoryId: string,
  ) => {
    event.preventDefault();
    if (!preferences.data || isSaving) return;
    renameMutation.mutate({
      revision: preferences.data.revision,
      categoryId,
      name: renameNames[categoryId] ?? "",
    });
  };

  const confirmDelete = () => {
    if (!preferences.data || !deleteCandidate || isSaving) return;
    deleteMutation.mutate({
      revision: preferences.data.revision,
      categoryId: deleteCandidate.id,
    });
  };

  const submitSubscriptionEdit = (
    event: React.FormEvent<HTMLFormElement>,
    feed: NonNullable<typeof subscriptions.data>[number],
  ) => {
    event.preventDefault();
    if (updateSubscriptionMutation.isPending) return;
    updateSubscriptionMutation.mutate({
      subscriptionId: feed.id,
      customTitle: subscriptionNames[feed.id]?.trim() || null,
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
        className="space-y-4 rounded-lg border p-5"
        aria-labelledby="navigation-title"
      >
        <div>
          <h2 id="navigation-title" className="font-medium text-lg">
            Reading overview
          </h2>
          <p className="text-muted-foreground text-sm">
            Counts update when you move a feed or read an item.
          </p>
        </div>
        {navigation.isPending ? (
          <p role="status">Loading reading counts…</p>
        ) : null}
        {navigation.isError ? (
          <p role="alert">Unable to load reading counts. Try again.</p>
        ) : null}
        {navigation.data ? (
          <nav aria-label="Feed navigation">
            <ul className="space-y-2">
              <li>
                <CountLabel
                  name="All items"
                  itemCount={navigation.data.total.itemCount}
                  unreadCount={navigation.data.total.unreadCount}
                />
              </li>
              {navigation.data.categories.map((category) => (
                <li key={category.id} className="space-y-1">
                  <CountLabel
                    name={category.name}
                    itemCount={category.itemCount}
                    unreadCount={category.unreadCount}
                  />
                  <ul className="ml-4 space-y-1 border-l pl-3">
                    {category.feeds.length > 0 ? (
                      category.feeds.map((feed) => (
                        <li key={feed.subscriptionId}>
                          <CountLabel
                            name={feed.customTitle ?? feed.title}
                            itemCount={feed.itemCount}
                            unreadCount={feed.unreadCount}
                          />
                        </li>
                      ))
                    ) : (
                      <li className="px-2 py-1 text-muted-foreground text-sm">
                        No feeds assigned
                      </li>
                    )}
                  </ul>
                </li>
              ))}
              <li>
                <CountLabel
                  name="Uncategorized"
                  itemCount={navigation.data.uncategorized.itemCount}
                  unreadCount={navigation.data.uncategorized.unreadCount}
                />
              </li>
            </ul>
          </nav>
        ) : null}
      </section>

      <section
        className="space-y-5 rounded-lg border p-5"
        aria-labelledby="feeds-title"
      >
        <div>
          <h2 id="feeds-title" className="font-medium text-lg">
            Your feeds
          </h2>
          <p className="text-muted-foreground text-sm">
            Add a feed URL and we will check it before saving.
          </p>
        </div>
        {health.data ? (
          <section
            aria-labelledby="feed-health-summary"
            className="rounded-md border p-3"
          >
            <h3 id="feed-health-summary" className="font-medium text-sm">
              Feed health
            </h3>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {(["active", "stale", "error"] as const).map((healthName) => (
                <span key={healthName}>
                  {health.data.counts.find(
                    (entry) => entry.health === healthName,
                  )?.count ?? 0}{" "}
                  {healthName}
                </span>
              ))}
            </div>
          </section>
        ) : null}
        <label className="grid gap-2 text-sm" htmlFor="feed-url">
          Feed URL
        </label>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (subscriptionMutation.isPending) return;
            subscriptionMutation.mutate({ url: subscriptionUrl });
          }}
          aria-busy={subscriptionMutation.isPending}
        >
          <input
            className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2"
            id="feed-url"
            name="feedUrl"
            type="url"
            required
            inputMode="url"
            autoComplete="url"
            placeholder="https://example.com/feed.xml"
            value={subscriptionUrl}
            disabled={subscriptionMutation.isPending}
            aria-required="true"
            aria-invalid={subscriptionError ? "true" : undefined}
            aria-describedby={subscriptionError ? "feed-url-error" : undefined}
            onChange={(event) => {
              setSubscriptionUrl(event.target.value);
              if (subscriptionError) setSubscriptionError(null);
            }}
          />
          <button
            className="rounded-md border px-3 py-2 text-sm"
            type="submit"
            disabled={subscriptionMutation.isPending}
          >
            {subscriptionMutation.isPending ? "Checking feed…" : "Add feed"}
          </button>
        </form>
        {subscriptionError ? (
          <p id="feed-url-error" role="alert">
            {subscriptionError}
          </p>
        ) : null}
        {subscriptionMessage ? (
          <p role="status" aria-live="polite">
            {subscriptionMessage}
          </p>
        ) : null}
        {subscriptions.isPending ? (
          <p role="status" aria-live="polite">
            Loading your feeds…
          </p>
        ) : null}
        {subscriptions.isError ? (
          <p role="alert">Unable to load your feeds. Try again.</p>
        ) : null}
        {subscriptions.data?.length ? (
          <ul
            className="grid gap-3 sm:grid-cols-2"
            aria-label="Subscribed feeds"
            ref={feedListRef}
          >
            {subscriptions.data.map((feed) => (
              <li className="flex gap-3 rounded-md border p-3" key={feed.id}>
                <img
                  className="mt-1 size-8 rounded object-contain"
                  src={
                    feed.iconUrl ??
                    `${new URL(feed.canonicalUrl).origin}/favicon.ico`
                  }
                  alt=""
                  width="32"
                  height="32"
                />
                <div className="min-w-0">
                  <h3 className="font-medium">
                    {feed.customTitle ?? feed.title}
                  </h3>
                  <p className="line-clamp-2 text-muted-foreground text-sm">
                    {feed.description ?? "No description available."}
                  </p>
                  <a
                    className="block truncate text-muted-foreground text-xs underline"
                    href={feed.canonicalUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {feed.canonicalUrl}
                  </a>
                  <FeedHealth
                    health={feed.health}
                    lastSuccessfulFetchAt={feed.lastSuccessfulFetchAt}
                    errorCategory={feed.errorCategory}
                    likelyPermanentFailureAt={feed.likelyPermanentFailureAt}
                  />
                  <button
                    className="mt-3 inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                    type="button"
                    disabled={retryingFeeds[feed.id] === true}
                    aria-busy={retryingFeeds[feed.id] === true}
                    aria-label={`Retry ${feed.customTitle ?? feed.title}`}
                    onClick={() =>
                      retryMutation.mutate({ subscriptionId: feed.id })
                    }
                  >
                    <RefreshCw aria-hidden="true" size={14} />
                    {retryingFeeds[feed.id] ? "Queueing retry…" : "Retry feed"}
                  </button>
                  {preferences.data ? (
                    <label className="mt-3 grid gap-1 text-sm">
                      Category for {feed.customTitle ?? feed.title}
                      <select
                        className="rounded-md border bg-background px-2 py-1"
                        value={feed.categoryId ?? ""}
                        disabled={assignmentMutation.isPending}
                        onChange={(event) =>
                          assignmentMutation.mutate({
                            subscriptionId: feed.id,
                            categoryId: event.target.value || null,
                          })
                        }
                      >
                        <option value="">Uncategorized</option>
                        {preferences.data.categories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <form
                    className="mt-3 flex flex-col gap-2 sm:flex-row"
                    onSubmit={(event) => submitSubscriptionEdit(event, feed)}
                  >
                    <label
                      className="grid min-w-0 flex-1 gap-1 text-sm"
                      htmlFor={`subscription-title-${feed.id}`}
                    >
                      Custom title for {feed.title}
                      <input
                        className="min-w-0 rounded-md border bg-background px-2 py-1 text-sm"
                        id={`subscription-title-${feed.id}`}
                        name={`subscription-${feed.id}-title`}
                        autoComplete="off"
                        value={
                          subscriptionNames[feed.id] ?? feed.customTitle ?? ""
                        }
                        disabled={isSaving}
                        placeholder={feed.title}
                        onChange={(event) =>
                          setSubscriptionNames((current) => ({
                            ...current,
                            [feed.id]: event.target.value,
                          }))
                        }
                      />
                    </label>
                    <button
                      className="rounded-md border px-3 py-2 text-sm"
                      type="submit"
                      disabled={isSaving}
                    >
                      Save feed
                    </button>
                    <button
                      className="rounded-md border px-3 py-2 text-sm"
                      type="button"
                      disabled={isSaving}
                      aria-label={`Remove ${feed.customTitle ?? feed.title}`}
                      onClick={(event) => {
                        removeSubscriptionTriggerRef.current =
                          event.currentTarget;
                        setSubscriptionRemovalError(null);
                        setRemoveSubscriptionCandidate({
                          id: feed.id,
                          name: feed.customTitle ?? feed.title,
                        });
                      }}
                    >
                      Remove
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {assignmentError ? <p role="alert">{assignmentError}</p> : null}
        {subscriptionEditError ? (
          <p role="alert">
            Unable to update this feed. {subscriptionEditError}
          </p>
        ) : null}
      </section>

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

        {preferences.data ? (
          <div className="space-y-2">
            <div>
              <h3 className="font-medium text-sm">Categories</h3>
              <p className="text-muted-foreground text-sm">
                Organize feeds with names you recognize.
              </p>
            </div>
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={submitCreate}
            >
              <label className="sr-only" htmlFor="new-category-name">
                New category name
              </label>
              <input
                className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2"
                id="new-category-name"
                name="categoryName"
                autoComplete="off"
                aria-required="true"
                aria-describedby={
                  categoryErrors.create ? "create-category-error" : undefined
                }
                placeholder="New category name"
                value={createName}
                disabled={isSaving}
                onChange={(event) => setCreateName(event.target.value)}
              />
              <button
                className="rounded-md border px-3 py-2 text-sm"
                type="submit"
                disabled={isSaving}
              >
                Create category
              </button>
            </form>
            {categoryErrors.create ? (
              <p id="create-category-error" role="alert">
                {categoryErrors.create}
              </p>
            ) : null}
            <ol
              className="space-y-2"
              aria-label="Category order"
              ref={categoryListRef}
            >
              {preferences.data.categories.map((category, index) => (
                <li
                  className="space-y-3 rounded-md border px-3 py-3"
                  key={category.id}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span>{category.name}</span>
                    <span className="flex gap-2">
                      <button
                        className="rounded border px-2 py-1 text-sm disabled:opacity-50"
                        type="button"
                        aria-label={`Move up ${category.name}`}
                        disabled={index === 0 || isSaving}
                        onClick={() => moveCategory(category.id, -1)}
                      >
                        Move up
                      </button>
                      <button
                        className="rounded border px-2 py-1 text-sm disabled:opacity-50"
                        type="button"
                        aria-label={`Move down ${category.name}`}
                        disabled={
                          index === preferences.data.categories.length - 1 ||
                          isSaving
                        }
                        onClick={() => moveCategory(category.id, 1)}
                      >
                        Move down
                      </button>
                    </span>
                  </div>
                  <form
                    className="flex flex-col gap-2 sm:flex-row"
                    onSubmit={(event) => submitRename(event, category.id)}
                  >
                    <label
                      className="sr-only"
                      htmlFor={`rename-${category.id}`}
                    >
                      Rename {category.name}
                    </label>
                    <input
                      className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-sm"
                      id={`rename-${category.id}`}
                      name={`category-${category.id}-name`}
                      autoComplete="off"
                      value={renameNames[category.id] ?? category.name}
                      aria-required="true"
                      aria-describedby={
                        categoryErrors[category.id]
                          ? `error-${category.id}`
                          : undefined
                      }
                      disabled={isSaving}
                      onChange={(event) =>
                        setRenameNames((current) => ({
                          ...current,
                          [category.id]: event.target.value,
                        }))
                      }
                    />
                    <button
                      className="rounded-md border px-3 py-2 text-sm"
                      type="submit"
                      aria-label={`Save name for ${category.name}`}
                      disabled={isSaving}
                    >
                      Save name
                    </button>
                    <button
                      className="rounded-md border px-3 py-2 text-sm"
                      type="button"
                      aria-label={`Delete ${category.name}`}
                      disabled={isSaving}
                      onClick={(event) => {
                        deleteTriggerRef.current = event.currentTarget;
                        setDeleteCandidate({
                          id: category.id,
                          name: category.name,
                        });
                      }}
                    >
                      Delete
                    </button>
                  </form>
                  {categoryErrors[category.id] ? (
                    <p id={`error-${category.id}`} role="alert">
                      {categoryErrors[category.id]}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
            <fieldset className="rounded-md border border-dashed px-3 py-2 text-sm">
              <legend className="sr-only">Fixed category</legend>
              Uncategorized
            </fieldset>
            {undo ? (
              <button
                className="rounded-md border px-3 py-2 text-sm"
                type="button"
                disabled={isSaving}
                aria-label={`Undo deletion of ${undo.name}`}
                ref={undoButtonRef}
                onClick={() => {
                  if (preferences.data)
                    undoMutation.mutate({
                      revision: preferences.data.revision,
                      categoryId: undo.id,
                    });
                }}
              >
                Undo deletion of {undo.name} (until{" "}
                {undo.until.toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                })}
                )
              </button>
            ) : null}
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
      {deleteCandidate ? (
        <div
          className="fixed inset-0 grid place-items-center bg-black/40 p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-category-title"
          tabIndex={-1}
          ref={dialogRef}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              dialogCloseFocusRef.current = "trigger";
              setDeleteCandidate(null);
            }
            if (event.key !== "Tab" || !dialogRef.current) return;
            const focusable = Array.from(
              dialogRef.current.querySelectorAll<HTMLElement>(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
              ),
            );
            if (focusable.length === 0) {
              event.preventDefault();
              dialogRef.current.focus();
              return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (
              event.shiftKey &&
              (document.activeElement === first ||
                document.activeElement === dialogRef.current)
            ) {
              event.preventDefault();
              last.focus();
            } else if (
              !event.shiftKey &&
              (document.activeElement === last ||
                document.activeElement === dialogRef.current)
            ) {
              event.preventDefault();
              first.focus();
            }
          }}
        >
          <div className="w-full max-w-md space-y-4 rounded-lg bg-background p-6 shadow-lg">
            <h2 id="delete-category-title" className="font-medium text-lg">
              Delete {deleteCandidate.name}?
            </h2>
            <p className="text-muted-foreground text-sm">
              Deletion is scheduled for 10 minutes. You can undo it before then.
            </p>
            <div className="flex justify-end gap-2">
              {subscriptionRemovalError ? (
                <p
                  id="remove-subscription-error"
                  className="mr-auto text-sm"
                  role="alert"
                >
                  Unable to remove this feed. The subscription was kept.{" "}
                  {subscriptionRemovalError}
                </p>
              ) : null}
              <button
                className="rounded-md border px-3 py-2 text-sm"
                type="button"
                onClick={() => {
                  dialogCloseFocusRef.current = "trigger";
                  setDeleteCandidate(null);
                }}
              >
                Cancel
              </button>
              <button
                className="rounded-md border px-3 py-2 text-sm"
                type="button"
                disabled={isSaving}
                onClick={confirmDelete}
                aria-label={`Confirm delete ${deleteCandidate.name}`}
              >
                Confirm delete
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {removeSubscriptionCandidate ? (
        <div
          className="fixed inset-0 grid place-items-center bg-black/40 p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-subscription-title"
          aria-describedby="remove-subscription-description"
          tabIndex={-1}
          ref={subscriptionDialogRef}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              subscriptionDialogCloseFocusRef.current = true;
              setRemoveSubscriptionCandidate(null);
              return;
            }
            if (event.key !== "Tab" || !subscriptionDialogRef.current) return;
            const focusable = Array.from(
              subscriptionDialogRef.current.querySelectorAll<HTMLElement>(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
              ),
            );
            if (focusable.length === 0) {
              event.preventDefault();
              subscriptionDialogRef.current.focus();
              return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (
              event.shiftKey &&
              (document.activeElement === first ||
                document.activeElement === subscriptionDialogRef.current)
            ) {
              event.preventDefault();
              last.focus();
            } else if (
              !event.shiftKey &&
              (document.activeElement === last ||
                document.activeElement === subscriptionDialogRef.current)
            ) {
              event.preventDefault();
              first.focus();
            }
          }}
        >
          <div className="w-full max-w-md space-y-4 rounded-lg bg-background p-6 shadow-lg">
            <h2 id="remove-subscription-title" className="font-medium text-lg">
              Remove {removeSubscriptionCandidate.name}?
            </h2>
            <p
              id="remove-subscription-description"
              className="text-muted-foreground text-sm"
            >
              This removes the feed from your account. Its articles, read state,
              and bookmarks stay available while the source is shared or within
              the retention window.
            </p>
            <div className="flex justify-end gap-2">
              <button
                className="rounded-md border px-3 py-2 text-sm"
                type="button"
                onClick={() => {
                  subscriptionDialogCloseFocusRef.current = true;
                  setRemoveSubscriptionCandidate(null);
                }}
              >
                Cancel
              </button>
              <button
                className="rounded-md border px-3 py-2 text-sm"
                type="button"
                disabled={isSaving}
                aria-label={`Confirm remove ${removeSubscriptionCandidate.name}`}
                aria-describedby={
                  subscriptionRemovalError
                    ? "remove-subscription-error"
                    : undefined
                }
                onClick={() =>
                  removeSubscriptionMutation.mutate({
                    subscriptionId: removeSubscriptionCandidate.id,
                  })
                }
              >
                Confirm remove
              </button>
            </div>
          </div>
        </div>
      ) : null}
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

function isCategoryValidation(error: unknown) {
  if (!error || typeof error !== "object" || !("data" in error)) return false;
  return (error as { data?: { code?: unknown } }).data?.code === "BAD_REQUEST";
}
