import { Pool } from "pg";

const createIndexSql = `CREATE INDEX CONCURRENTLY IF NOT EXISTS "feed_item_feed_url_idx" ON "feed_item" USING btree ("feed_id", "item_url");`;

const validateIndexSql = `DO $$
DECLARE
  index_is_valid boolean;
  index_definition text;
BEGIN
  SELECT i.indisvalid, pg_get_indexdef(i.indexrelid)
  INTO index_is_valid, index_definition
  FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'feed_item_feed_url_idx';

  IF NOT FOUND OR NOT index_is_valid OR index_definition <> 'CREATE INDEX feed_item_feed_url_idx ON public.feed_item USING btree (feed_id, item_url)' THEN
    RAISE EXCEPTION 'feed_item_feed_url_idx is missing, invalid, or has an unexpected definition: %', index_definition;
  END IF;
END $$;`;

export const concurrentIndexSql = `${createIndexSql}
${validateIndexSql}`;

export async function createConcurrentIndexes(
  connectionString = process.env.DATABASE_URL ?? "",
): Promise<void> {
  if (!connectionString.trim()) {
    throw new Error(
      "Database connection string must not be empty or whitespace",
    );
  }

  const pool = new Pool({ connectionString });
  try {
    await pool.query(createIndexSql);
    await pool.query(validateIndexSql);
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.endsWith("/concurrent-indexes.ts")) {
  await createConcurrentIndexes();
}
