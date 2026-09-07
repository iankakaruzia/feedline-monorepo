import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Menu, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { GettingStartedChecklist } from "@/components/getting-started-checklist";
import { GuestConversionPrompt } from "@/components/guest-conversion-prompt";
import { ModeToggle } from "@/components/mode-toggle";
import { NavigationSidebar } from "@/components/navigation-sidebar";
import UserMenu from "@/components/user-menu";
import { shouldFocusSearch } from "@/lib/search-hotkey";
import { trpc } from "@/utils/trpc";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigation = useQuery(trpc.ingestion.navigation.queryOptions());
  const navigate = useNavigate();

  useEffect(() => {
    if (!mobileOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  // `/` reaches search from anywhere: it focuses the field when search is already on
  // screen, and otherwise opens the search page, which focuses its own empty field.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!shouldFocusSearch(event)) return;
      event.preventDefault();

      const input = document.querySelector<HTMLInputElement>(
        "[data-search-input]",
      );
      if (input) {
        input.focus();
        input.select();
        return;
      }
      void navigate({ to: "/search" });
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [navigate]);

  return (
    <div className="relative flex min-h-full flex-col bg-background">
      <header className="flex h-14 items-center justify-between border-b bg-background px-3">
        <span
          className="font-semibold text-lg tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-app-shell-heading
          tabIndex={-1}
        >
          Feedline
        </span>
        <div className="flex items-center gap-2">
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-md border px-2.5 text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground sm:px-3"
            // Loaded up front rather than on hover, so pressing `/` lands on a route
            // that is ready to take the very next keystroke.
            preload="render"
            to="/search"
          >
            <Search aria-hidden="true" size={16} />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 font-mono text-[0.6875rem] sm:inline">
              /
            </kbd>
            <span className="sr-only sm:hidden">Search</span>
          </Link>
          <ModeToggle />
          <UserMenu />
          <button
            className="inline-flex size-11 items-center justify-center rounded-md hover:bg-muted lg:hidden"
            type="button"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileOpen}
            aria-controls="application-sidebar"
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? (
              <X aria-hidden="true" size={20} />
            ) : (
              <Menu aria-hidden="true" size={20} />
            )}
          </button>
        </div>
      </header>
      <GuestConversionPrompt />
      {/* Mutually exclusive with the prompt above: a guest cannot onboard. */}
      <GettingStartedChecklist />
      <div className="flex min-h-0 flex-1 lg:flex-row">
        <NavigationSidebar
          navigation={navigation.data}
          navigationError={navigation.isError}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileOpen}
          onToggleCollapsed={() =>
            setSidebarCollapsed((collapsed) => !collapsed)
          }
          onNavigate={() => setMobileOpen(false)}
        />
        <div className="min-h-0 min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
