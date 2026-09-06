import { DEFAULT_PREFERENCES } from "@feedline-monorepo/api/preferences";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useGuestConversion } from "@/components/guest-conversion-provider";
import type { FeedLayout, FeedRowVariant } from "@/lib/layout-preference";
import {
  isSplitUnavailable,
  layoutAnnouncement,
  recordLayoutPreferenceSuccessIntent,
  resolveLayout,
  rowVariantFor,
  SPLIT_MEDIA_QUERY,
  shouldAttemptLayoutUpdate,
} from "@/lib/layout-preference";
import {
  announcePreferenceChange,
  applyPreferencePatch,
  isExternalPreferenceUpdate,
  isPreferenceConflict,
} from "@/lib/preferences";
import { useMediaQuery } from "@/lib/use-media-query";
import { queryClient, trpc } from "@/utils/trpc";

export type ResolvedLayout = {
  preferred: FeedLayout;
  resolved: FeedLayout;
  rowVariant: FeedRowVariant;
  isSplit: boolean;
  isSplitUnavailable: boolean;
  isPending: boolean;
  announcement: string;
};

export type LayoutPreference = ResolvedLayout & {
  setLayout: (layout: FeedLayout) => void;
};

export function useResolvedLayout(): ResolvedLayout {
  const isWideViewport = useMediaQuery(SPLIT_MEDIA_QUERY);
  const preferences = useQuery(trpc.preferences.get.queryOptions());
  const preferred = preferences.data?.layout ?? DEFAULT_PREFERENCES.layout;
  const resolved = resolveLayout(preferred, isWideViewport);

  return {
    preferred,
    resolved,
    rowVariant: rowVariantFor(resolved),
    isSplit: resolved === "split",
    isSplitUnavailable: isSplitUnavailable(preferred, isWideViewport),
    isPending: preferences.isPending,
    announcement: layoutAnnouncement(preferred, isWideViewport),
  };
}

export function useLayoutPreference(): LayoutPreference {
  // Reading the session store again here makes the account menu close itself
  // whenever the extra fetch settles.
  const { session } = useRouteContext({ from: "/_auth" });
  const { recordLayoutChange } = useGuestConversion();
  const ownerId = session.data?.user.id;
  const [sourceId] = useState(() => crypto.randomUUID());
  const resolvedLayout = useResolvedLayout();
  const preferences = useQuery(trpc.preferences.get.queryOptions());

  useEffect(() => {
    if (!ownerId || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(`feedline-preferences:${ownerId}`);
    channel.onmessage = (event) => {
      if (!isExternalPreferenceUpdate(event.data, sourceId)) return;
      void queryClient.invalidateQueries({
        queryKey: trpc.preferences.get.queryKey(),
      });
    };
    return () => channel.close();
  }, [ownerId, sourceId]);

  const updateOptions = trpc.preferences.update.mutationOptions();
  const updateMutation = useMutation({
    mutationKey: updateOptions.mutationKey,
    mutationFn: updateOptions.mutationFn,
    onMutate: async (input) => {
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
    onError: (error, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(
          trpc.preferences.get.queryKey(),
          context.previous,
        );
      }
      if (isPreferenceConflict(error)) {
        void queryClient.invalidateQueries({
          queryKey: trpc.preferences.get.queryKey(),
        });
      }
    },
    onSuccess: (snapshot, input, context) => {
      queryClient.setQueryData(trpc.preferences.get.queryKey(), snapshot);
      announcePreferenceChange(ownerId, sourceId);
      recordLayoutPreferenceSuccessIntent(
        context?.previous?.layout,
        input.layout,
        recordLayoutChange,
      );
    },
  });

  return {
    ...resolvedLayout,
    setLayout: (layout) => {
      const revision = preferences.data?.revision;
      if (
        !shouldAttemptLayoutUpdate(
          revision,
          resolvedLayout.preferred,
          layout,
          updateMutation.isPending,
        )
      ) {
        return;
      }
      updateMutation.mutate({ revision, layout });
    },
  };
}
