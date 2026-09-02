import { Button } from "@feedline-monorepo/ui/components/button";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { startGuestSession } from "@/lib/guest-session";

export function GuestEntryButton() {
  const navigate = useNavigate();
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <Button
        type="button"
        className="w-full"
        disabled={isStarting}
        onClick={async () => {
          setError(null);
          setIsStarting(true);
          const result = await startGuestSession();
          if (result !== true) {
            setError(result.message);
            setIsStarting(false);
            return;
          }
          try {
            await navigate({ to: "/dashboard" });
          } catch {
            setError("Unable to open the dashboard. Try again.");
            setIsStarting(false);
          }
        }}
      >
        {isStarting ? "Starting guest mode…" : "Try as Guest"}
      </Button>
      {error ? (
        <p className="text-destructive text-sm" role="alert" aria-live="polite">
          {error}
        </p>
      ) : null}
    </div>
  );
}
