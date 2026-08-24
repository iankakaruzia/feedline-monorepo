import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { concurrentIndexSql } from "./concurrent-indexes";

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
    expect(concurrentIndexSql).toContain("RAISE EXCEPTION");
  });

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
