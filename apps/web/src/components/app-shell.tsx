import { useQuery } from "@tanstack/react-query";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ModeToggle } from "@/components/mode-toggle";
import { NavigationSidebar } from "@/components/navigation-sidebar";
import UserMenu from "@/components/user-menu";
import { trpc } from "@/utils/trpc";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigation = useQuery(trpc.ingestion.navigation.queryOptions());

  useEffect(() => {
    if (!mobileOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  return (
    <div className="relative flex min-h-full flex-col bg-background">
      <header className="flex min-h-14 items-center justify-between border-b bg-background px-3">
        <span className="font-semibold text-lg tracking-tight">Feedline</span>
        <div className="flex items-center gap-2">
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
