import { useMutation } from "@tanstack/react-query";
import { useCallback } from "react";

import { useGuestConversion } from "@/components/guest-conversion-provider";
import { broadcastBookmarkChange } from "@/lib/bookmark-channel";
import { setBookmarkInPages, setBookmarkOnItem } from "@/lib/bookmarks";
import { type DigestStateData, setDigestItemState } from "@/lib/digest";
import { queryClient, trpc } from "@/utils/trpc";

/** The paginated surfaces an article's saved state appears on. */
function pagedPathKeys() {
  return [
    trpc.ingestion.items.pathKey(),
    trpc.ingestion.searchItems.pathKey(),
    trpc.ingestion.savedItems.pathKey(),
  ];
}

/** Every cached surface, including the reader's single fetched article. */
function affectedPathKeys() {
  return [...pagedPathKeys(), trpc.ingestion.item.pathKey()];
}

type BookmarkItem = { id: string; isBookmarked: boolean };

type BookmarkPages = {
  pages: Array<{ items: BookmarkItem[] }>;
  pageParams: unknown[];
};

/**
 * Saving and unsaving, wired the same way from every surface that offers it.
 *
 * The optimistic write reaches the item list, search results and the saved list at
 * once, because the same article can be on screen in more than one of them, and a
 * failure restores every snapshot it took. `onAnnounce` receives plain sentences for
 * the caller's live region — the announcement is the caller's, because each surface
 * already owns one.
 */
export function useBookmarkMutation({
  onAnnounce,
  onRemoved,
}: {
  onAnnounce: (message: string) => void;
  /**
   * Called after a successful removal, so a surface can offer to undo it. `savedAt`
   * arrives as an ISO string, the way every other instant crosses this API.
   */
  onRemoved?: (input: { itemId: string; savedAt: string | null }) => void;
}) {
  const { recordBookmarkSaved } = useGuestConversion();

  const mutation = useMutation({
    ...trpc.ingestion.setBookmark.mutationOptions(),
    scope: { id: "feedline-bookmarks" },
    onMutate: async (input) => {
      const snapshots: Array<[readonly unknown[], unknown]> = [];
      for (const pathKey of pagedPathKeys()) {
        await queryClient.cancelQueries({ queryKey: pathKey });
        for (const [queryKey, data] of queryClient.getQueriesData<
          BookmarkPages | undefined
        >({ queryKey: pathKey })) {
          if (!data) continue;
          snapshots.push([queryKey, data]);
          queryClient.setQueryData(
            queryKey,
            setBookmarkInPages(data, input.itemId, input.bookmarked),
          );
        }
      }

      const itemPathKey = trpc.ingestion.item.pathKey();
      await queryClient.cancelQueries({ queryKey: itemPathKey });
      for (const [queryKey, data] of queryClient.getQueriesData<
        BookmarkItem | undefined
      >({ queryKey: itemPathKey })) {
        if (!data) continue;
        snapshots.push([queryKey, data]);
        queryClient.setQueryData(
          queryKey,
          setBookmarkOnItem(data, input.itemId, input.bookmarked),
        );
      }

      // The digest is grouped rather than paged, and deliberately absent from
      // the invalidation below: it is a snapshot of the reader's visit, so it
      // takes the optimistic write and is not refetched underneath them.
      const digestPathKey = trpc.digest.get.pathKey();
      await queryClient.cancelQueries({ queryKey: digestPathKey });
      for (const [queryKey, data] of queryClient.getQueriesData<
        DigestStateData | undefined
      >({ queryKey: digestPathKey })) {
        if (!data) continue;
        snapshots.push([queryKey, data]);
        queryClient.setQueryData(
          queryKey,
          setDigestItemState(data, input.itemId, {
            isBookmarked: input.bookmarked,
          }),
        );
      }

      return { snapshots };
    },
    onError: (error, input, context) => {
      for (const [queryKey, data] of context?.snapshots ?? []) {
        queryClient.setQueryData(queryKey, data);
      }
      onAnnounce(
        input.bookmarked
          ? `Unable to save the item. ${error.message}`
          : `Unable to remove the item. ${error.message}`,
      );
    },
    onSuccess: (result, input) => {
      if (input.bookmarked) {
        onAnnounce("Saved to your reading list.");
        recordBookmarkSaved();
      } else {
        onAnnounce("Removed from your saved items.");
        onRemoved?.({ itemId: input.itemId, savedAt: result.savedAt });
      }
      broadcastBookmarkChange();
    },
    onSettled: () => {
      for (const pathKey of affectedPathKeys()) {
        void queryClient.invalidateQueries({ queryKey: pathKey });
      }
      void queryClient.invalidateQueries({
        queryKey: trpc.ingestion.navigation.queryKey(),
      });
    },
  });

  const toggle = useCallback(
    (itemId: string, bookmarked: boolean) => {
      mutation.mutate({ itemId, bookmarked });
    },
    [mutation.mutate],
  );

  return { toggle, mutate: mutation.mutate, isPending: mutation.isPending };
}
