import { eq, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "./schema";
import { readerVisit } from "./schema";

type Database = NodePgDatabase<typeof schema>;

/**
 * How long a reader has to be away before returning counts as a new visit.
 * A reload, a second tab, or a walk to the kettle extends the visit they are
 * already in; the digest window would otherwise collapse to nothing the moment
 * they pressed refresh.
 */
export const VISIT_GAP_MS = 4 * 60 * 60 * 1000;

/** Matches `touchGuest`: at most one write per reader per five minutes. */
const VISIT_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export type ReaderVisit = {
  lastActiveAt: Date;
  previousVisitEndedAt: Date | null;
};

export function createVisitRepository(database: Database) {
  return {
    /**
     * Records activity and, when the reader has been away longer than the gap,
     * rolls the visit over by remembering when the previous one ended.
     *
     * One statement, no read and no transaction, because this runs on every
     * request. The `setWhere` clause is the throttle; the gap is longer than
     * it, so a rollover always passes.
     */
    async touchVisit(ownerId: string, now = new Date()): Promise<void> {
      const gapCutoff = new Date(now.getTime() - VISIT_GAP_MS);
      const touchCutoff = new Date(now.getTime() - VISIT_TOUCH_INTERVAL_MS);
      await database
        .insert(readerVisit)
        .values({ ownerId, lastActiveAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: readerVisit.ownerId,
          set: {
            previousVisitEndedAt: sql`case
              when ${readerVisit.lastActiveAt} <= ${gapCutoff}
                then ${readerVisit.lastActiveAt}
              else ${readerVisit.previousVisitEndedAt}
            end`,
            lastActiveAt: now,
            updatedAt: now,
          },
          setWhere: lte(readerVisit.lastActiveAt, touchCutoff),
        });
    },

    async readVisit(ownerId: string): Promise<ReaderVisit | null> {
      const [row] = await database
        .select({
          lastActiveAt: readerVisit.lastActiveAt,
          previousVisitEndedAt: readerVisit.previousVisitEndedAt,
        })
        .from(readerVisit)
        .where(eq(readerVisit.ownerId, ownerId))
        .limit(1);
      return row ?? null;
    },
  };
}
