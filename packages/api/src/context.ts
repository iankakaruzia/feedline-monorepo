import { auth } from "@feedline-monorepo/auth";
import type { Context as HonoContext } from "hono";

import { getAuthorizationContext } from "./authorization";
import { purgeExpiredGuests, touchGuest } from "./guest-lifecycle";

export type CreateContextOptions = {
  context: HonoContext;
};

export async function createContext({ context }: CreateContextOptions) {
  const session = await auth.api.getSession({
    headers: context.req.raw.headers,
  });
  const authorization = getAuthorizationContext(session);
  await purgeExpiredGuests();
  if (authorization?.isGuest) {
    await touchGuest(authorization.ownerId);
  }

  return {
    auth: authorization,
    authorization,
    session,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
