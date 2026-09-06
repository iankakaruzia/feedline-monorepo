import { Link, useLocation } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useGuestConversion } from "@/components/guest-conversion-provider";
import { restoreFocusAfterGuestPromptDismiss } from "@/lib/guest-conversion-state";
import { buildCurrentReturnPath } from "@/lib/return-path";

const TITLE_ID = "guest-conversion-prompt-title";

export function GuestConversionPrompt() {
  const location = useLocation();
  const { dismissPrompt, isPromptVisible } = useGuestConversion();
  const returnTo = buildCurrentReturnPath(location);
  const wasDismissed = useRef(false);

  // The prompt never takes focus when it appears; it only hands focus onward
  // once the user removes the control they were standing on.
  useEffect(() => {
    if (isPromptVisible || !wasDismissed.current) return;
    wasDismissed.current = false;
    restoreFocusAfterGuestPromptDismiss(document);
  }, [isPromptVisible]);

  return (
    <div aria-atomic="true" aria-live="polite">
      {isPromptVisible ? (
        <aside
          aria-labelledby={TITLE_ID}
          className="border-b bg-muted/40 px-3 py-3"
        >
          <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold text-base" id={TITLE_ID}>
                Keep Your Reading Line
              </p>
              <p className="mt-1 text-muted-foreground text-sm">
                Create an account to keep your read state and layout, add custom
                feeds, and sync across devices. Your current setup will
                transfer.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                search={{ returnTo }}
                to="/login"
              >
                Create Account
              </Link>
              <button
                aria-label="Dismiss account prompt"
                className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                onClick={() => {
                  wasDismissed.current = true;
                  dismissPrompt();
                }}
                type="button"
              >
                <X aria-hidden="true" size={20} />
              </button>
            </div>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
