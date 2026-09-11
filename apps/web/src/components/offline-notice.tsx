import { Wifi, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useOnlineStatus } from "@/lib/use-online-status";

/** Controls that stop working offline point here for the reason why. */
export const OFFLINE_NOTICE_ID = "offline-notice";

const BACK_ONLINE_MS = 4_000;

/**
 * Says what still works while the connection is down, and once, briefly, that
 * it is back. The live region is always mounted so the first message into it
 * is announced; nothing here moves focus.
 */
export function OfflineNotice() {
  const online = useOnlineStatus();
  const wasOffline = useRef(false);
  const [backOnline, setBackOnline] = useState(false);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setBackOnline(false);
      return;
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    setBackOnline(true);
    const timer = setTimeout(() => setBackOnline(false), BACK_ONLINE_MS);
    return () => clearTimeout(timer);
  }, [online]);

  return (
    <div aria-live="polite" role="status">
      {online ? null : (
        <p
          className="flex items-center gap-2 border-b bg-muted px-4 py-2 text-sm"
          id={OFFLINE_NOTICE_ID}
        >
          <WifiOff aria-hidden="true" className="shrink-0" size={16} />
          You're offline. Articles already loaded stay readable, and Feedline
          will catch up when you reconnect.
        </p>
      )}
      {online && backOnline ? (
        <p className="flex items-center gap-2 border-b px-4 py-2 text-muted-foreground text-sm">
          <Wifi
            aria-hidden="true"
            className="shrink-0 text-success"
            size={16}
          />
          Back online.
        </p>
      ) : null}
    </div>
  );
}
