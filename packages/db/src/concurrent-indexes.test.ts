import { describe, expect, it } from "vitest";

import { concurrentIndexSql } from "./concurrent-indexes";

describe("concurrent index rollout", () => {
  it("uses PostgreSQL's non-blocking index command", () => {
    expect(concurrentIndexSql).toContain("CREATE INDEX CONCURRENTLY");
    expect(concurrentIndexSql).not.toMatch(/CREATE INDEX(?! CONCURRENTLY)/);
  });
});
