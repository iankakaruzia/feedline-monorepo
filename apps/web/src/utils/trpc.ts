import type { AppRouter } from "@feedline-monorepo/api/routers/index";
import { env } from "@feedline-monorepo/env/web";
import { onlineManager, QueryCache, QueryClient } from "@tanstack/react-query";
import {
  createTRPCClient,
  httpBatchLink,
  httpLink,
  splitLink,
} from "@trpc/client";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import { toast } from "sonner";

import { getServerUrl } from "@/utils/server-url";

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      // A background refetch still has its last answer on screen, and every
      // surface that polls says so in place; a toast per failed poll — or per
      // query while the connection is down — is noise, not news.
      if (query.state.data !== undefined || !onlineManager.isOnline()) return;
      toast.error(error.message, {
        action: {
          label: "retry",
          onClick: () => {
            query.invalidate();
          },
        },
      });
    },
  }),
});

const url = `${getServerUrl(env.VITE_SERVER_URL)}/trpc`;

function fetchWithCredentials(input: RequestInfo | URL, init?: RequestInit) {
  return fetch(input, { ...init, credentials: "include" });
}

export const trpcClient = createTRPCClient<AppRouter>({
  links: [
    // Refreshes run several at once and each answers when its feed does. In a
    // batch they would share one response and wait for the slowest feed.
    splitLink({
      condition: (op) => op.path === "ingestion.refresh",
      true: httpLink({ url, fetch: fetchWithCredentials }),
      false: httpBatchLink({ url, fetch: fetchWithCredentials }),
    }),
  ],
});

export const trpc = createTRPCOptionsProxy<AppRouter>({
  client: trpcClient,
  queryClient,
});
