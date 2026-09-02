import { Toaster } from "@feedline-monorepo/ui/components/sonner";
import type { QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";

import Header from "@/components/header";
import { ThemeProvider } from "@/components/theme-provider";
import type { trpc } from "@/utils/trpc";

import "../index.css";

export interface RouterAppContext {
  trpc: typeof trpc;
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterAppContext>()({
  component: RootComponent,
  head: () => ({
    meta: [
      {
        title: "Feedline",
      },
      {
        name: "description",
        content: "A calm, customizable reading space for tech content.",
      },
    ],
    links: [
      {
        rel: "icon",
        href: "/favicon.svg",
        type: "image/svg+xml",
      },
    ],
  }),
});

function RootComponent() {
  const isApplicationRoute = useRouterState({
    select: (state) =>
      state.matches.some((match) => match.routeId === "/_auth"),
  });

  return (
    <>
      <HeadContent />
      <ThemeProvider
        attribute="class"
        defaultTheme="system"
        enableSystem
        disableTransitionOnChange
        storageKey="vite-ui-theme"
      >
        <a
          href="#main-content"
          className="sr-only bg-background text-foreground ring-ring focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:px-3 focus:py-2 focus:ring-2"
        >
          Skip to main content
        </a>
        <div
          className={
            isApplicationRoute ? "h-svh" : "grid h-svh grid-rows-[auto_1fr]"
          }
        >
          {isApplicationRoute ? null : <Header />}
          <main
            id="main-content"
            className="h-full min-h-0 overflow-auto"
            tabIndex={-1}
          >
            <Outlet />
          </main>
        </div>
        <Toaster richColors />
      </ThemeProvider>
      <TanStackRouterDevtools position="bottom-left" />
      <ReactQueryDevtools position="bottom" buttonPosition="bottom-right" />
    </>
  );
}
