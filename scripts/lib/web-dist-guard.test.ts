import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { findForbiddenDistContent } from "./web-dist-guard";

describe("findForbiddenDistContent", () => {
  it("passes a clean dist directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "web-dist-clean-"));
    writeFileSync(
      join(dir, "index.html"),
      "<!doctype html><title>Frontpage</title>",
    );

    expect(findForbiddenDistContent(dir)).toEqual([]);
  });

  it("flags challenge reference strings in text assets", () => {
    const dir = mkdtempSync(join(tmpdir(), "web-dist-dirty-"));
    mkdirSync(join(dir, "assets"));
    writeFileSync(
      join(dir, "assets", "readme.js"),
      'export const docs = "See Project Reference Index for authority";',
    );

    const findings = findForbiddenDistContent(dir);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.file).toBe(join("assets", "readme.js"));
  });
});
