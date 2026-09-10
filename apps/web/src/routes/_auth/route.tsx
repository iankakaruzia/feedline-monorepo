import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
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
      <ShortcutsProvider>
        <AppShell>
          <Outlet />
        </AppShell>
      </ShortcutsProvider>
    </GuestConversionProvider>
  );
}
