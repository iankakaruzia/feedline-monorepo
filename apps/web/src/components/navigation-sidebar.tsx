import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Rss,
  Search,
  Sparkles,
} from "lucide-react";
import { useFeedHealth } from "@/components/feed-health-provider";
import { healthSummaryLine } from "@/lib/feed-health";

type NavigationFeed = {
  subscriptionId: string;
  feedId: string;
  title: string;
  customTitle: string | null;
  unreadCount: number;
};

type NavigationSnapshot = {
  categories: Array<{
    id: string;
    name: string;
    unreadCount: number;
    feeds: NavigationFeed[];
  }>;
  uncategorized: {
    unreadCount: number;
    feeds: NavigationFeed[];
  };
  total: { unreadCount: number };
  saved: { count: number };
};

export function NavigationSidebar({
  navigation,
  navigationError,
  collapsed,
  mobileOpen,
  onToggleCollapsed,
  onNavigate,
}: {
  navigation: NavigationSnapshot | undefined;
  navigationError: boolean;
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapsed: () => void;
  onNavigate: () => void;
}) {
  return (
    <aside
      id="application-sidebar"
      className="absolute inset-x-0 top-14 z-20 hidden max-h-[calc(100svh-3.5rem)] overflow-y-auto border-b bg-sidebar text-sidebar-foreground shadow-lg data-[open=true]:flex data-[open=true]:flex-col lg:relative lg:inset-auto lg:top-auto lg:flex lg:h-full lg:max-h-none lg:min-h-0 lg:w-(--sidebar-width) lg:shrink-0 lg:flex-col lg:border-r lg:border-b-0 lg:shadow-none lg:transition-[width] lg:duration-200 lg:ease-out data-[collapsed=true]:lg:w-16"
      data-collapsed={collapsed}
      data-open={mobileOpen}
      aria-label="Application sidebar"
    >
      <div className="flex min-h-14 items-center justify-between gap-3 border-b px-4 lg:min-h-16">
        <span
          className="truncate font-semibold text-lg tracking-tight data-[collapsed=true]:lg:sr-only"
          data-collapsed={collapsed}
        >
          Feedline
        </span>
        <button
          className="hidden size-11 shrink-0 items-center justify-center rounded-md text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:inline-flex"
          type="button"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={onToggleCollapsed}
        >
          {collapsed ? (
            <PanelLeftOpen aria-hidden="true" size={18} />
          ) : (
            <PanelLeftClose aria-hidden="true" size={18} />
          )}
        </button>
      </div>

      <nav
        className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-3"
        aria-label="Application"
      >
        <section aria-labelledby="library-nav-title">
          <h2
            id="library-nav-title"
            className="px-3 pb-2 font-medium text-sidebar-foreground/60 text-xs uppercase tracking-wider data-[collapsed=true]:lg:sr-only"
            data-collapsed={collapsed}
          >
            Library
          </h2>
          <ul className="grid gap-1">
            <li>
              <Link
                className="flex min-h-11 items-center gap-3 rounded-md px-3 font-medium text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground data-[status=active]:shadow-sm"
                activeProps={{ "aria-current": "page" }}
                to="/digest"
                onClick={onNavigate}
              >
                <Sparkles aria-hidden="true" size={18} />
                <span
                  className="min-w-0 truncate data-[collapsed=true]:lg:sr-only"
                  data-collapsed={collapsed}
                >
                  Digest
                </span>
              </Link>
            </li>
            <li>
              <Link
                className="flex min-h-11 items-center gap-3 rounded-md px-3 font-medium text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground data-[status=active]:shadow-sm"
                activeProps={{ "aria-current": "page" }}
                to="/dashboard"
                search={{}}
                activeOptions={{ exact: true }}
                onClick={onNavigate}
              >
                <LayoutDashboard aria-hidden="true" size={18} />
                <span
                  className="min-w-0 truncate data-[collapsed=true]:lg:sr-only"
                  data-collapsed={collapsed}
                >
                  All Items
                </span>
              </Link>
            </li>
            <li>
              <Link
                className="flex min-h-11 items-center gap-3 rounded-md px-3 font-medium text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground data-[status=active]:shadow-sm"
                activeProps={{ "aria-current": "page" }}
                to="/saved"
                search={{}}
                onClick={onNavigate}
              >
                <Bookmark aria-hidden="true" size={18} />
                <span
                  className="min-w-0 flex-1 truncate data-[collapsed=true]:lg:sr-only"
                  data-collapsed={collapsed}
                >
                  Saved
                </span>
                {navigation ? (
                  <CountLabel
                    collapsed={collapsed}
                    count={navigation.saved.count}
                    label="Saved items"
                  />
                ) : null}
              </Link>
            </li>
            <li>
              <Link
                className="flex min-h-11 items-center gap-3 rounded-md px-3 font-medium text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground data-[status=active]:shadow-sm"
                activeProps={{ "aria-current": "page" }}
                to="/search"
                search={{}}
                onClick={onNavigate}
              >
                <Search aria-hidden="true" size={18} />
                <span
                  className="min-w-0 truncate data-[collapsed=true]:lg:sr-only"
                  data-collapsed={collapsed}
                >
                  Search
                </span>
              </Link>
            </li>
            <li>
              <Link
                className="flex min-h-11 items-center gap-3 rounded-md px-3 font-medium text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground data-[status=active]:shadow-sm"
                activeProps={{ "aria-current": "page" }}
                to="/feeds"
                onClick={onNavigate}
              >
                <Rss aria-hidden="true" size={18} />
                <span
                  className="min-w-0 truncate data-[collapsed=true]:lg:sr-only"
                  data-collapsed={collapsed}
                >
                  Feeds
                </span>
              </Link>
            </li>
          </ul>
        </section>

        <section aria-labelledby="feeds-nav-title">
          <div className="flex items-center justify-between gap-2 px-3 pb-2">
            <h2
              id="feeds-nav-title"
              className="font-medium text-sidebar-foreground/60 text-xs uppercase tracking-wider data-[collapsed=true]:lg:sr-only"
              data-collapsed={collapsed}
            >
              Feeds
            </h2>
            <span
              className="text-sidebar-foreground/60 text-xs tabular-nums data-[collapsed=true]:lg:sr-only"
              data-collapsed={collapsed}
            >
              {navigation ? countLabel(navigation.total.unreadCount) : "—"}
            </span>
          </div>
          <HealthSummaryLink collapsed={collapsed} onNavigate={onNavigate} />
          <NavigationTree
            navigation={navigation}
            navigationError={navigationError}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        </section>
      </nav>
    </aside>
  );
}

function NavigationTree({
  navigation,
  navigationError,
  collapsed,
  onNavigate,
}: {
  navigation: NavigationSnapshot | undefined;
  navigationError: boolean;
  collapsed: boolean;
  onNavigate: () => void;
}) {
  if (!navigation) {
    return navigationError ? (
      <p className="px-3 text-destructive text-sm" role="alert">
        Unable to load feeds. Try again.
      </p>
    ) : (
      <p
        className="px-3 text-sidebar-foreground/60 text-sm data-[collapsed=true]:lg:sr-only"
        data-collapsed={collapsed}
      >
        Loading feeds…
      </p>
    );
  }

  return (
    <ul className="grid gap-1">
      {navigation.categories.map((category) => (
        <li key={category.id}>
          <Link
            activeProps={{ "aria-current": "page" }}
            className="flex min-h-11 items-center gap-2 rounded-md px-3 text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground data-[status=active]:shadow-sm"
            to="/dashboard"
            search={{ category: category.id }}
            onClick={onNavigate}
          >
            <ChevronDown aria-hidden="true" className="shrink-0" size={15} />
            <span
              className="min-w-0 flex-1 truncate data-[collapsed=true]:lg:sr-only"
              data-collapsed={collapsed}
            >
              {category.name}
            </span>
            <CountLabel
              count={category.unreadCount}
              label={`${category.name} unread`}
              collapsed={collapsed}
            />
          </Link>
          <NavigationFeedList
            feeds={category.feeds}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        </li>
      ))}
      <li>
        <Link
          activeProps={{ "aria-current": "page" }}
          className="flex min-h-11 items-center gap-2 rounded-md px-3 text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground data-[status=active]:shadow-sm"
          to="/dashboard"
          search={{ uncategorized: true }}
          onClick={onNavigate}
        >
          <ChevronDown aria-hidden="true" className="shrink-0" size={15} />
          <span
            className="min-w-0 flex-1 truncate data-[collapsed=true]:lg:sr-only"
            data-collapsed={collapsed}
          >
            Uncategorized
          </span>
          <CountLabel
            count={navigation.uncategorized.unreadCount}
            label="Uncategorized unread"
            collapsed={collapsed}
          />
        </Link>
        <NavigationFeedList
          feeds={navigation.uncategorized.feeds}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      </li>
    </ul>
  );
}

/**
 * The whole library's health in one line. Feeds that need attention link to
 * the summary on `/feeds`; a healthy library is stated quietly, not linked.
 */
function HealthSummaryLink({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate: () => void;
}) {
  const { counts } = useFeedHealth();
  const line = counts ? healthSummaryLine(counts) : null;
  if (!line) return null;

  if (line.tone === "healthy") {
    return (
      <p
        className="flex items-center gap-2 px-3 pb-2 text-sidebar-foreground/60 text-xs data-[collapsed=true]:lg:sr-only"
        data-collapsed={collapsed}
      >
        <CheckCircle2 aria-hidden="true" className="text-success" size={14} />
        {line.text}
      </p>
    );
  }
  return (
    <Link
      className="mb-2 flex min-h-11 items-center gap-2 rounded-md px-3 font-medium text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      hash="feed-health"
      onClick={onNavigate}
      to="/feeds"
    >
      <AlertCircle
        aria-hidden="true"
        className="shrink-0 text-error"
        size={16}
      />
      <span
        className="min-w-0 truncate data-[collapsed=true]:lg:sr-only"
        data-collapsed={collapsed}
      >
        {line.text}
      </span>
    </Link>
  );
}

function NavigationFeedList({
  feeds,
  collapsed,
  onNavigate,
}: {
  feeds: NavigationFeed[];
  collapsed: boolean;
  onNavigate: () => void;
}) {
  const { byFeedId } = useFeedHealth();

  return (
    <ul className="ml-4 border-sidebar-border border-l pl-2">
      {feeds.length > 0 ? (
        feeds.map((feed) => (
          <li key={feed.subscriptionId}>
            <Link
              className="flex min-h-10 items-center justify-between gap-2 rounded-md px-3 text-sidebar-foreground/80 text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground data-[status=active]:shadow-sm"
              to="/dashboard"
              search={{ feed: feed.feedId }}
              onClick={onNavigate}
            >
              <span
                className="flex min-w-0 items-center gap-1.5 data-[collapsed=true]:lg:sr-only"
                data-collapsed={collapsed}
              >
                <span className="min-w-0 truncate">
                  {feed.customTitle ?? feed.title}
                </span>
                {byFeedId.get(feed.feedId)?.health === "error" ? (
                  <>
                    <AlertCircle
                      aria-hidden="true"
                      className="shrink-0 text-error"
                      size={13}
                    />
                    <span className="sr-only">(couldn't be refreshed)</span>
                  </>
                ) : null}
              </span>
              <CountLabel
                count={feed.unreadCount}
                label={`${feed.customTitle ?? feed.title} unread`}
                collapsed={collapsed}
              />
            </Link>
          </li>
        ))
      ) : (
        <li
          className="px-3 py-2 text-sidebar-foreground/60 text-xs data-[collapsed=true]:lg:sr-only"
          data-collapsed={collapsed}
        >
          No feeds yet
        </li>
      )}
    </ul>
  );
}

function CountLabel({
  count,
  label,
  collapsed,
}: {
  count: number;
  label: string;
  collapsed: boolean;
}) {
  return (
    <span
      className="shrink-0 text-sidebar-foreground/60 text-xs tabular-nums data-[collapsed=true]:lg:sr-only"
      data-collapsed={collapsed}
    >
      <span className="sr-only">
        {label}: {count}
      </span>
      <span aria-hidden="true">{countLabel(count)}</span>
    </span>
  );
}

function countLabel(count: number) {
  return count > 99 ? "99+" : String(count);
}
