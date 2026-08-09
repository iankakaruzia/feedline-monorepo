import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { findForbiddenDistContent } from "./lib/web-dist-guard";

const distDir = resolve(process.cwd(), "apps/web/dist");

if (!existsSync(distDir)) {
  console.error(
    `Web dist not found at ${distDir}. Run \`pnpm --filter web build\` first.`,
  );
  process.exit(1);
}

const findings = findForbiddenDistContent(distDir);

if (findings.length > 0) {
  console.error("Challenge reference material found in apps/web/dist:");
  for (const finding of findings) {
    console.error(`- ${finding.file} matched /${finding.pattern}/`);
  }
  process.exit(1);
}

console.log("Web dist is free of challenge reference material.");
