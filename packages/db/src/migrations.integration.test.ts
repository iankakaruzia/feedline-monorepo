import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createConcurrentIndexes } from "./concurrent-indexes";
import { seedPer24Fixtures } from "./fixtures";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

describe("PER-24 migrated database", () => {
  beforeAll(async () => {
    // Indexes built with CREATE INDEX CONCURRENTLY cannot ship inside Drizzle's
    // transactional migrations, so the rollout runs here too. It is idempotent, and
    // running it means these tests exercise the script operators actually run.
    await createConcurrentIndexes();
    await seedPer24Fixtures();
  });

  it("has applied the complete forward migration chain", async () => {
    const migrations = await pool.query<{ count: string }>(
      "SELECT count(*) FROM drizzle.__drizzle_migrations",
    );

    expect(Number(migrations.rows[0]?.count)).toBeGreaterThanOrEqual(5);
  });

  it("contains the owner-scoped schema and critical indexes", async () => {
    const tables = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'feed', 'feed_item', 'feed_fetch_attempt', 'category',
          'subscription', 'item_read_state', 'bookmark',
          'user_preference', 'reading_activity'
        )
    `);

    expect(tables.rows.map((row) => row.table_name).sort()).toEqual([
      "bookmark",
      "category",
      "feed",
      "feed_fetch_attempt",
      "feed_item",
      "item_read_state",
      "reading_activity",
      "subscription",
      "user_preference",
    ]);

    const indexes = await pool.query<{ indexname: string; indexdef: string }>(`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname IN (
           'feed_item_search_vector_idx', 'subscription_owner_category_feed_idx',
           'bookmark_owner_created_idx',
           'user_guest_expiry_idx'
        )
    `);

    expect(indexes.rows.map((row) => row.indexname).sort()).toEqual([
      "bookmark_owner_created_idx",
      "feed_item_search_vector_idx",
      "subscription_owner_category_feed_idx",
      "user_guest_expiry_idx",
    ]);
  });

  it("adds a default revision for preference compare-and-swap writes", async () => {
    const columns = await pool.query<{ column_default: string | null }>(`
      SELECT column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'user_preference'
        AND column_name = 'revision'
    `);

    expect(columns.rows).toEqual([{ column_default: "0" }]);
  });

  it("creates a generated search document and enforces owner/category pairing", async () => {
    const userId = `schema-test-${Date.now()}`;
    const categoryId = crypto.randomUUID();
    const feedId = crypto.randomUUID();
    const itemId = crypto.randomUUID();

    await pool.query(
      `INSERT INTO "user" (id, name, email, is_anonymous, last_active_at)
       VALUES ($1, 'Schema Test', $2, false, now())`,
      [userId, `${userId}@example.test`],
    );
    await pool.query(
      `INSERT INTO category (id, owner_id, name, normalized_name, position)
       VALUES ($1, $2, 'Test', 'test', 1)`,
      [categoryId, userId],
    );
    await pool.query(
      `INSERT INTO feed (id, canonical_url, title) VALUES ($1, $2, 'Test feed')`,
      [feedId, `https://example.test/${feedId}`],
    );
    await pool.query(
      `INSERT INTO feed_item (id, feed_id, identity_kind, identity_value, title, summary)
       VALUES ($1, $2, 'guid', $3, 'Database design', 'Postgres indexing')`,
      [itemId, feedId, itemId],
    );

    const item = await pool.query<{ search_vector: string }>(
      "SELECT search_vector::text FROM feed_item WHERE id = $1",
      [itemId],
    );
    // Weighted and stemmed by the feedline_search configuration: title lexemes
    // carry weight A, summary lexemes weight B.
    expect(item.rows[0]?.search_vector).toMatch(/'databas':\d+A/u);
    expect(item.rows[0]?.search_vector).toMatch(/'index':\d+B/u);

    await expect(
      pool.query(
        `INSERT INTO subscription (owner_id, feed_id, category_id)
         VALUES ($1, $2, $3)`,
        [`missing-owner-${userId}`, feedId, categoryId],
      ),
    ).rejects.toThrow();

    await pool.query(`DELETE FROM "user" WHERE id = $1`, [userId]);
  });

  it("preserves category lifecycle columns and owner-scoped uniqueness", async () => {
    const columns = await pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'category'
        AND column_name = 'pending_delete_at'
    `);
    expect(columns.rows).toEqual([{ column_name: "pending_delete_at" }]);

    const constraints = await pool.query<{ conname: string }>(`
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'category'::regclass
        AND conname IN (
          'category_owner_name_unique',
          'category_owner_position_unique'
        )
    `);
    expect(constraints.rows.map((row) => row.conname).sort()).toEqual([
      "category_owner_name_unique",
      "category_owner_position_unique",
    ]);
  });

  it("sets subscription categories to null when the owner-scoped category is deleted", async () => {
    const constraint = await pool.query<{
      confdeltype: string;
      conname: string;
    }>(`
      SELECT conname, confdeltype
      FROM pg_constraint
      WHERE conname = 'subscription_owner_category_fk'
    `);
    expect(constraint.rows).toEqual([
      { conname: "subscription_owner_category_fk", confdeltype: "n" },
    ]);
  });

  it("uncategorizes subscriptions when a category is deleted", async () => {
    const userId = `category-test-${Date.now()}`;
    const categoryId = crypto.randomUUID();
    const feedId = crypto.randomUUID();

    await pool.query(
      `INSERT INTO "user" (id, name, email, is_anonymous, last_active_at)
       VALUES ($1, 'Category Test', $2, false, now())`,
      [userId, `${userId}@example.test`],
    );
    await pool.query(
      `INSERT INTO category (id, owner_id, name, normalized_name, position)
       VALUES ($1, $2, 'Temporary', 'temporary', 1)`,
      [categoryId, userId],
    );
    await pool.query(
      `INSERT INTO feed (id, canonical_url, title) VALUES ($1, $2, 'Category feed')`,
      [feedId, `https://category.example/${feedId}`],
    );
    await pool.query(
      `INSERT INTO subscription (owner_id, feed_id, category_id)
       VALUES ($1, $2, $3)`,
      [userId, feedId, categoryId],
    );

    await pool.query("DELETE FROM category WHERE id = $1", [categoryId]);

    const subscription = await pool.query<{ category_id: string | null }>(
      "SELECT category_id FROM subscription WHERE owner_id = $1 AND feed_id = $2",
      [userId, feedId],
    );
    expect(subscription.rows[0]?.category_id).toBeNull();

    await pool.query(`DELETE FROM "user" WHERE id = $1`, [userId]);
    await pool.query("DELETE FROM feed WHERE id = $1", [feedId]);
  });

  it("loads the representative fixture scale without changing ownership", async () => {
    const result = await pool.query<{
      feeds: string;
      items: string;
      bookmarks: string;
      read_states: string;
    }>(`
      SELECT
        (SELECT count(*) FROM subscription WHERE owner_id = 'per24-fixture-owner') AS feeds,
        (SELECT count(*) FROM feed_item WHERE feed_id IN (
          SELECT feed_id FROM subscription WHERE owner_id = 'per24-fixture-owner'
        )) AS items,
        (SELECT count(*) FROM bookmark WHERE owner_id = 'per24-fixture-owner') AS bookmarks,
        (SELECT count(*) FROM item_read_state WHERE owner_id = 'per24-fixture-owner') AS read_states
    `);

    expect(result.rows[0]).toMatchObject({
      feeds: "100",
      items: "10000",
      bookmarks: "500",
      read_states: "2500",
    });
  });

  it("can reseed while another owner shares a fixture feed", async () => {
    const userId = `fixture-sharing-${Date.now()}`;
    const feed = await pool.query<{ id: string }>(
      "SELECT id FROM feed WHERE canonical_url = $1",
      ["https://fixtures.example/feed-1.xml"],
    );
    const feedId = feed.rows[0]?.id;
    if (!feedId) {
      throw new Error("Fixture feed was not seeded");
    }

    await pool.query(
      `INSERT INTO "user" (id, name, email, is_anonymous, last_active_at)
       VALUES ($1, 'Sharing Test', $2, false, now())`,
      [userId, `${userId}@example.test`],
    );
    await pool.query(
      "INSERT INTO subscription (owner_id, feed_id) VALUES ($1, $2)",
      [userId, feedId],
    );

    await seedPer24Fixtures();

    const subscriptions = await pool.query<{ count: string }>(
      "SELECT count(*) FROM subscription WHERE owner_id = 'per24-fixture-owner'",
    );
    expect(subscriptions.rows[0]?.count).toBe("100");
    await pool.query('DELETE FROM "user" WHERE id = $1', [userId]);
  });

  it("produces analyzable owner-first timeline and search plans", async () => {
    const timeline = await pool.query<{ "QUERY PLAN": unknown }>(`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT fi.id, fi.title, fi.published_at
      FROM subscription s
      JOIN feed_item fi ON fi.feed_id = s.feed_id
      WHERE s.owner_id = 'per24-fixture-owner'
        AND (fi.published_at, fi.id) < (now(), 'ffffffff-ffff-ffff-ffff-ffffffffffff')
      ORDER BY fi.published_at DESC NULLS LAST, fi.id DESC
      LIMIT 50
    `);
    const search = await pool.query<{ "QUERY PLAN": unknown }>(`
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT fi.id, fi.title
      FROM subscription s
      JOIN feed_item fi ON fi.feed_id = s.feed_id
      WHERE s.owner_id = 'per24-fixture-owner'
        AND fi.search_vector @@ websearch_to_tsquery('public.feedline_search', 'article 37')
      LIMIT 50
    `);

    expect(timeline.rows[0]?.["QUERY PLAN"]).toBeDefined();
    expect(search.rows[0]?.["QUERY PLAN"]).toBeDefined();
    expect(JSON.stringify(timeline.rows[0])).toContain("Execution Time");

    // PER-52 requires search results within 500ms at the fixture's data volume, which
    // depends on the GIN index carrying the match. The term is deliberately selective:
    // every fixture item shares one summary, so a word from it matches all 10,000 rows
    // and a sequential scan is genuinely the cheaper plan — not a case worth pinning.
    const plan = search.rows[0]?.["QUERY PLAN"] as
      | [{ "Execution Time": number }]
      | undefined;
    expect(JSON.stringify(search.rows[0])).toContain(
      "feed_item_search_vector_idx",
    );
    expect(plan?.[0]?.["Execution Time"]).toBeLessThan(500);
  });
});

afterAll(async () => {
  await pool.end();
});
