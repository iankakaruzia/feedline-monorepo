import { createFileRoute, Outlet, useParams } from "@tanstack/react-router";
import { z } from "zod";
import { FeedItemList } from "@/components/feed-item-list";
import { useResolvedLayout } from "@/lib/use-layout-preference";

export const Route = createFileRoute("/_auth/dashboard")({
  validateSearch: z
    .object({
      category: z.uuid().optional(),
      feed: z.uuid().optional(),
    })
    .refine(({ category, feed }) => !(category && feed), {
      message: "Choose a category or feed, not both",
    }),
  component: DashboardLayoutRoute,
});

function DashboardLayoutRoute() {
  const search = Route.useSearch();
  const params = useParams({ strict: false });
  const layout = useResolvedLayout();

  if (!layout.isSplit) return <Outlet />;

  return (
    <div className="flex h-[calc(100svh-3.5rem)] min-h-0 overflow-hidden">
      <div className="flex w-88 min-w-0 shrink-0 xl:w-104">
        <FeedItemList
          destination={{ categoryId: search.category, feedId: search.feed }}
          isSplitPane
          selectedItemId={params.itemId}
        />
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </div>
    </div>
  );
}
