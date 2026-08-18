import { db } from "@feedline-monorepo/db";
import { user } from "@feedline-monorepo/db/schema/auth";
import { and, eq, inArray, lt } from "drizzle-orm";

import { guestExpiryCutoff } from "./guest-expiry";

const GUEST_TOUCH_INTERVAL_MS = 5 * 60 * 1000;
const GUEST_PURGE_INTERVAL_MS = 5 * 60 * 1000;
const PURGE_BATCH_SIZE = 100;
let lastPurgeAt = 0;

export async function touchGuest(ownerId: string, now = new Date()) {
  const staleCutoff = new Date(now.getTime() - GUEST_TOUCH_INTERVAL_MS);
  await db
    .update(user)
    .set({ lastActiveAt: now })
    .where(
      and(
        eq(user.id, ownerId),
        eq(user.isAnonymous, true),
        lt(user.lastActiveAt, staleCutoff),
      ),
    );
}

export async function purgeExpiredGuests(now = new Date()) {
  const expiryCutoff = guestExpiryCutoff(now);

  while (true) {
    const expiredGuests = await db
      .select({ id: user.id })
      .from(user)
      .where(
        and(eq(user.isAnonymous, true), lt(user.lastActiveAt, expiryCutoff)),
      )
      .limit(PURGE_BATCH_SIZE);
    if (expiredGuests.length === 0) return;

    await db.delete(user).where(
      and(
        inArray(
          user.id,
          expiredGuests.map((guest) => guest.id),
        ),
        eq(user.isAnonymous, true),
        lt(user.lastActiveAt, expiryCutoff),
      ),
    );
  }
}

export function scheduleGuestPurge(now = new Date()) {
  if (now.getTime() - lastPurgeAt < GUEST_PURGE_INTERVAL_MS) return;
  lastPurgeAt = now.getTime();
  void purgeExpiredGuests(now).catch((error: unknown) => {
    console.error("Guest preference cleanup failed", error);
  });
}
