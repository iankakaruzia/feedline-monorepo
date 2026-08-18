import { db } from "@feedline-monorepo/db";
import { user } from "@feedline-monorepo/db/schema/auth";
import { and, eq, lt } from "drizzle-orm";

import { guestExpiryCutoff } from "./guest-expiry";

export async function touchGuest(ownerId: string, now = new Date()) {
  await db
    .update(user)
    .set({ lastActiveAt: now })
    .where(and(eq(user.id, ownerId), eq(user.isAnonymous, true)));
}

export async function purgeExpiredGuests(now = new Date()) {
  await db
    .delete(user)
    .where(
      and(
        eq(user.isAnonymous, true),
        lt(user.lastActiveAt, guestExpiryCutoff(now)),
      ),
    );
}
