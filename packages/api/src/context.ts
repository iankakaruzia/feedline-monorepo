import { auth } from "@feedline-monorepo/auth";
import { visitRepository } from "@feedline-monorepo/db";
import type { FeedFetchResult } from "@feedline-monorepo/feed-ingestion";
import type { Context as HonoContext } from "hono";

import { getAuthorizationContext } from "./authorization";
import { scheduleGuestPurge, touchGuest } from "./guest-lifecycle";
import type { RefreshFeedOutcome } from "./refresh";

export type CreateContextOptions = {
  context: HonoContext;
  feedFetchGateway?: {
    fetch(input: {
      url: string;
      etag?: string | null;
      lastModified?: string | null;
    }): Promise<FeedFetchResult>;
  };
  /**
   * Runs the ingestion job over these feeds and reports what each one did.
   * Injected rather than imported: the job lives in the server app, and a
   * reader's refresh has to be that same job, not a second one beside it.
   */
  refreshFeeds?: (
    feedIds: string[],
  ) => Promise<{ results: RefreshFeedOutcome[] }>;
};

export async function createContext({
  context,
  feedFetchGateway,
  refreshFeeds,
}: CreateContextOptions) {
  const session = await auth.api.getSession({
    headers: context.req.raw.headers,
  });
  const authorization = getAuthorizationContext(session);
  if (authorization?.isGuest) {
    await touchGuest(authorization.ownerId);
  } else if (authorization) {
    // Every request is evidence the reader is here. The write is throttled and
    // rolls the visit over on its own, so the digest can read the marker in
    // the same request that produced it.
    await visitRepository.touchVisit(authorization.ownerId);
  }
  scheduleGuestPurge();

  return {
    auth: authorization,
    authorization,
    session,
    feedFetchGateway,
    refreshFeeds,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
