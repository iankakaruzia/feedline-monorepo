import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { FeedHealthProvider } from "@/components/feed-health-provider";
import { GuestConversionProvider } from "@/components/guest-conversion-provider";
import { ShortcutsProvider } from "@/components/shortcuts-provider";
import { authClient } from "@/lib/auth-client";

export const Route = createFileRoute("/_auth")({
  component: AuthLayout,
  beforeLoad: async ({ location }) => {
    const session = await authClient.getSession();
    if (!session.data) {
      throw redirect({
        to: "/login",
        search: {
          returnTo: location.href,
        },
      });
    }
    return { session };
  },
});

function AuthLayout() {
  return (
    <GuestConversionProvider>
      <FeedHealthProvider>
        <ShortcutsProvider>
          <AppShell>
            <Outlet />
          </AppShell>
        </ShortcutsProvider>
      </FeedHealthProvider>
    </GuestConversionProvider>
  );
}
