import { Button } from "@feedline-monorepo/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@feedline-monorepo/ui/components/dropdown-menu";
import { Skeleton } from "@feedline-monorepo/ui/components/skeleton";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage } from "@/lib/auth-errors";
import { getGuestPresentation } from "@/lib/guest-presentation";
import { buildCurrentReturnPath } from "@/lib/return-path";

export default function UserMenu() {
  const navigate = useNavigate();
  const location = useLocation();
  const { data: session, isPending } = authClient.useSession();
  const [isSigningOut, setIsSigningOut] = useState(false);

  if (isPending) {
    return <Skeleton className="h-9 w-24" />;
  }

  if (!session) {
    return (
      <Link to="/login">
        <Button variant="outline">Sign In</Button>
      </Link>
    );
  }

  const presentation = getGuestPresentation(session.user);
  const returnTo = buildCurrentReturnPath(location);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button className="min-h-11" variant="outline" />}
      >
        {presentation.label}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="bg-card">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {presentation.isGuest ? "Guest Session" : "My Account"}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {presentation.isGuest ? (
            <DropdownMenuItem
              render={<Link search={{ returnTo }} to="/login" />}
            >
              Create Account
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem>{session.user.email}</DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            disabled={isSigningOut}
            onClick={() => {
              setIsSigningOut(true);
              authClient.signOut({
                fetchOptions: {
                  onSuccess: () => {
                    setIsSigningOut(false);
                    navigate({
                      to: "/",
                    });
                  },
                  onError: (error) => {
                    setIsSigningOut(false);
                    toast.error(getAuthErrorMessage(error));
                  },
                },
              });
            }}
          >
            {isSigningOut ? "Signing Out…" : "Sign Out"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
