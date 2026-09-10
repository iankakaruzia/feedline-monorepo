import {
  createFileRoute,
  Outlet,
  redirect,
  useParams,
} from "@tanstack/react-router";
import { z } from "zod";
import { FeedItemList } from "@/components/feed-item-list";
import { getGuestPresentation } from "@/lib/guest-presentation";
import {
  markOnboardingOffered,
  wasOnboardingOffered,
} from "@/lib/onboarding-visit";
import { useResolvedLayout } from "@/lib/use-layout-preference";
import { countNavigationFeeds, shouldStartOnboarding } from "@/lib/welcome";

export const Route = createFileRoute("/_auth/dashboard")({
  validateSearch: z
    .object({
      category: z.uuid().optional(),
      feed: z.uuid().optional(),
      // Only ever true. A false one would be a second spelling of All Items,
      // and the server's cursor fingerprint tells the two apart.
      uncategorized: z.literal(true).optional(),
    })
    .refine(
      ({ category, feed, uncategorized }) =>
        [category, feed, uncategorized].filter(Boolean).length <= 1,
      { message: "Choose a category, a feed, or uncategorized" },
    ),
  // A reader with nothing to read is sent to onboarding once. Both queries are
  // ones the shell loads anyway, so ensureQueryData warms the cache rather than
  // adding a request. The guard lives here and not in the _auth layout, whose
  // beforeLoad runs on every authenticated navigation and stays a session check.
  beforeLoad: async ({ context }) => {
    const user = context.session?.data?.user;
    if (!user) return;
    // Offered at most once per session, so a failed or not-yet-visible
    // completion can never bounce a reader back into onboarding they left.
    if (wasOnboardingOffered(user.id)) return;

    let onboardingCompletedAt: string | null;
    let feedCount: number;
    try {
      const [preferences, navigation] = await Promise.all([
        context.queryClient.ensureQueryData(
          context.trpc.preferences.get.queryOptions(),
        ),
        context.queryClient.ensureQueryData(
          context.trpc.ingestion.navigation.queryOptions(),
        ),
      ]);
      onboardingCompletedAt = preferences.onboardingCompletedAt;
      feedCount = countNavigationFeeds(navigation);
    } catch {
      // Unreachable server: let the dashboard render its own error state rather
      // than sending someone to onboarding on the strength of a failed request.
      return;
    }

    if (
      shouldStartOnboarding({
        isGuest: getGuestPresentation(user).isGuest,
        feedCount,
        onboardingCompletedAt,
      })
    ) {
      markOnboardingOffered(user.id);
      throw redirect({ to: "/welcome" });
    }
  },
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
          destination={{
            categoryId: search.category,
            feedId: search.feed,
            uncategorized: search.uncategorized,
          }}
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
