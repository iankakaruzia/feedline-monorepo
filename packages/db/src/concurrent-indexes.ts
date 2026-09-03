import { Pool } from "pg";

// Drizzle Kit wraps generated migrations in a transaction and PostgreSQL forbids
// CREATE INDEX CONCURRENTLY inside one, so these indexes roll out here instead.
// Each statement is sent on its own: node-postgres uses the simple query protocol
// for multi-statement strings, which is itself an implicit transaction block.
//
// IF NOT EXISTS only prevents a duplicate-name error; it does not prove the existing
// index is valid or has the required definition. A rollout is complete only once its
// postcondition confirms indisvalid and the exact pg_get_indexdef.
const indexRollouts = [
  {
    name: "feed_item_feed_url_idx",
    create: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "feed_item_feed_url_idx" ON "feed_item" USING btree ("feed_id", "item_url");`,
    definition:
      "CREATE INDEX feed_item_feed_url_idx ON public.feed_item USING btree (feed_id, item_url)",
  },
  {
    name: "category_pending_delete_idx",
    create: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "category_pending_delete_idx" ON "category" USING btree ("pending_delete_at") WHERE "pending_delete_at" IS NOT NULL;`,
    definition:
      "CREATE INDEX category_pending_delete_idx ON public.category USING btree (pending_delete_at) WHERE (pending_delete_at IS NOT NULL)",
  },
  {
    name: "feed_item_search_vector_idx",
    create: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "feed_item_search_vector_idx" ON "feed_item" USING gin ("search_vector");`,
    definition:
      "CREATE INDEX feed_item_search_vector_idx ON public.feed_item USING gin (search_vector)",
  },
] as const;

function buildValidateIndexSql({
  name,
  definition,
}: {
  name: string;
  definition: string;
}) {
  return `DO $$
DECLARE
  index_is_valid boolean;
  index_definition text;
BEGIN
  SELECT i.indisvalid, pg_get_indexdef(i.indexrelid)
  INTO index_is_valid, index_definition
  FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = '${name}';

  IF NOT FOUND OR NOT index_is_valid OR index_definition <> '${definition}' THEN
    RAISE EXCEPTION '${name} is missing, invalid, or has an unexpected definition: %', index_definition;
  END IF;
END $$;`;
}

const createIndexSql = indexRollouts
  .map((rollout) => rollout.create)
  .join("\n");

export const concurrentIndexSql = [
  createIndexSql,
  ...indexRollouts.map(buildValidateIndexSql),
].join("\n");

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
    for (const rollout of indexRollouts) {
      await pool.query(rollout.create);
    }
    for (const rollout of indexRollouts) {
      await pool.query(buildValidateIndexSql(rollout));
    }
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.endsWith("/concurrent-indexes.ts")) {
  await createConcurrentIndexes();
}
