import { Pool } from "pg";

export const concurrentIndexSql = `CREATE INDEX CONCURRENTLY IF NOT EXISTS "feed_item_feed_url_idx" ON "feed_item" USING btree ("feed_id", "item_url");`;

export async function createConcurrentIndexes(
  connectionString = process.env.DATABASE_URL ?? "",
): Promise<void> {
  const pool = new Pool({ connectionString });
  try {
    await pool.query(concurrentIndexSql);
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.endsWith("/concurrent-indexes.ts")) {
  await createConcurrentIndexes();
}
