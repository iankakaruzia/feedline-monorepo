import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { FeedItemList } from "@/components/feed-item-list";

export const Route = createFileRoute("/_auth/dashboard")({
  validateSearch: z
    .object({
      category: z.uuid().optional(),
      feed: z.uuid().optional(),
    })
    .refine(({ category, feed }) => !(category && feed), {
      message: "Choose a category or feed, not both",
    }),
  component: DashboardRoute,
});

function DashboardRoute() {
  const search = Route.useSearch();
  return (
    <FeedItemList
      destination={{ categoryId: search.category, feedId: search.feed }}
    />
  );
}
