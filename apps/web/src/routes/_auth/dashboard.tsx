import { createFileRoute } from "@tanstack/react-router";
import { FeedItemList } from "@/components/feed-item-list";

export const Route = createFileRoute("/_auth/dashboard")({
  component: DashboardRoute,
});

function DashboardRoute() {
  return <FeedItemList />;
}
