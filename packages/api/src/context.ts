import { auth } from "@feedline-monorepo/auth";
import type { FeedFetchResult } from "@feedline-monorepo/feed-ingestion";
import type { Context as HonoContext } from "hono";

import { getAuthorizationContext } from "./authorization";
import { scheduleGuestPurge, touchGuest } from "./guest-lifecycle";

export type CreateContextOptions = {
  context: HonoContext;
  feedFetchGateway?: {
    fetch(input: {
      url: string;
      etag?: string | null;
      lastModified?: string | null;
    }): Promise<FeedFetchResult>;
  };
};

export async function createContext({
  context,
  feedFetchGateway,
}: CreateContextOptions) {
  const session = await auth.api.getSession({
    headers: context.req.raw.headers,
  });
  const authorization = getAuthorizationContext(session);
  if (authorization?.isGuest) {
    await touchGuest(authorization.ownerId);
  }
  scheduleGuestPurge();

  return {
    auth: authorization,
    authorization,
    session,
    feedFetchGateway,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
