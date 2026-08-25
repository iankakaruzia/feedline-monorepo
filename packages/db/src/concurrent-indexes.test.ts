import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

const poolConstructor = vi.fn();

vi.mock("pg", () => ({
  Pool: poolConstructor,
}));

const { concurrentIndexSql, createConcurrentIndexes } = await import(
  "./concurrent-indexes"
);

describe("concurrent index rollout", () => {
  it("uses PostgreSQL's non-blocking index command", () => {
    const createStatement = concurrentIndexSql.split("\n", 1)[0];
    expect(createStatement).toContain("CREATE INDEX CONCURRENTLY");
    expect(createStatement).not.toMatch(/CREATE INDEX(?! CONCURRENTLY)/);
  });

  it("validates the named index definition and validity after creation", () => {
    expect(concurrentIndexSql).toContain("pg_index");
    expect(concurrentIndexSql).toContain("indisvalid");
    expect(concurrentIndexSql).toContain("pg_get_indexdef");
    expect(concurrentIndexSql).toContain("feed_item_feed_url_idx");
    expect(concurrentIndexSql).toContain(
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS "category_pending_delete_idx" ON "category" USING btree ("pending_delete_at") WHERE "pending_delete_at" IS NOT NULL;',
    );
    expect(concurrentIndexSql).toContain(
      "index_definition <> 'CREATE INDEX category_pending_delete_idx ON public.category USING btree (pending_delete_at) WHERE (pending_delete_at IS NOT NULL)'",
    );
    expect(concurrentIndexSql).toContain("RAISE EXCEPTION");
  });

  it.each(["", "   ", "\n\t"])(
    "rejects a %j connection string before constructing a pool",
    async (connectionString) => {
      await expect(createConcurrentIndexes(connectionString)).rejects.toThrow(
        "Database connection string must not be empty or whitespace",
      );
      expect(poolConstructor).not.toHaveBeenCalled();
    },
  );

  it("keeps the 0006 forward migration record without executable index SQL", () => {
    const migration = readFileSync(
      new URL("./migrations/0006_bitter_yellow_claw.sql", import.meta.url),
      "utf8",
    );
    const journal = JSON.parse(
      readFileSync(
        new URL("./migrations/meta/_journal.json", import.meta.url),
        "utf8",
      ),
    ) as { entries: Array<{ idx: number; tag: string }> };
    const snapshot = JSON.parse(
      readFileSync(
        new URL("./migrations/meta/0006_snapshot.json", import.meta.url),
        "utf8",
      ),
    ) as { id: string; prevId: string; version: string; dialect: string };

    expect(migration).toContain("0006");
    expect(migration).toContain("pnpm db:concurrent-indexes");
    expect(migration).not.toMatch(/CREATE INDEX(?! CONCURRENTLY)/);
    expect(migration).not.toContain("CREATE INDEX CONCURRENTLY");
    expect(journal.entries.find((entry) => entry.idx === 6)).toMatchObject({
      tag: "0006_bitter_yellow_claw",
    });
    expect(snapshot).toMatchObject({
      id: "c479f103-b9fb-419f-a468-779fde1ad0a7",
      prevId: "baf9bbf2-0135-47f8-be62-527ccf318f8a",
      version: "7",
      dialect: "postgresql",
    });
  });

  it("documents the validated rollout command and executable recovery checks", () => {
    const documentation = readFileSync(
      new URL(
        "../../../docs/database/per-24-migrations-and-retention.md",
        import.meta.url,
      ),
      "utf8",
    );

    expect(documentation).toContain("pnpm db:concurrent-indexes");
    expect(documentation).not.toContain(
      "CREATE INDEX CONCURRENTLY IF NOT EXISTS",
    );
    expect(documentation).toContain("pg_index");
    expect(documentation).toContain("indisvalid");
    expect(documentation).toContain("pg_get_indexdef");
    expect(documentation).toContain("feed_item_feed_url_idx");
    expect(documentation).toContain("missing");
    expect(documentation).toContain("invalid");
    expect(documentation).toMatch(/mismatched definition/i);
    expect(documentation).toContain("operator review");
  });
});
