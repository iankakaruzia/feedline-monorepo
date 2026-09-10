import { createFileRoute } from "@tanstack/react-router";
import { BookOpen } from "lucide-react";
import { FeedItemList } from "@/components/feed-item-list";
import { useResolvedLayout } from "@/lib/use-layout-preference";

export const Route = createFileRoute("/_auth/dashboard/")({
  component: DashboardIndexRoute,
});

function DashboardIndexRoute() {
  const search = Route.useSearch();
  const layout = useResolvedLayout();

  if (layout.isSplit) return <ReaderPlaceholder />;

  return (
    <FeedItemList
      destination={{
        categoryId: search.category,
        feedId: search.feed,
        uncategorized: search.uncategorized,
      }}
    />
  );
}

function ReaderPlaceholder() {
  return (
    <div className="grid h-full min-h-96 place-items-center p-8 text-center">
      <div className="max-w-sm">
        <BookOpen
          aria-hidden="true"
          className="mx-auto text-muted-foreground"
          size={28}
        />
        <h2 className="mt-4 font-medium text-lg">Pick something to read</h2>
        <p className="mt-2 text-muted-foreground text-sm">
          Choose an item from the list and it opens here, beside the rest of
          your feed.
        </p>
      </div>
    </div>
  );
}
