import { createFileRoute } from "@tanstack/react-router";
import { FeedItemList } from "@/components/feed-item-list";

export const Route = createFileRoute("/_auth/dashboard/")({
  component: DashboardIndexRoute,
});

function DashboardIndexRoute() {
  const search = Route.useSearch();
  return (
    <FeedItemList
      destination={{ categoryId: search.category, feedId: search.feed }}
    />
  );
}
