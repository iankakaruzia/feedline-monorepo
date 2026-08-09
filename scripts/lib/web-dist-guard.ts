import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** Patterns that indicate challenge reference material leaked into the web build. */
export const FORBIDDEN_DIST_PATTERNS = [
  /linear\.app\/ikro-personal\/document/i,
  /\[Spec\]\s*Technical Requirements/i,
  /\[Starter\]\s*Design Tokens CSS/i,
  /\[Guidance\]\s*Brand Kit/i,
  /Project Reference Index/i,
  /Migrated from `spec\//i,
  /Migrated from `starter\//i,
  /Frontend Mentor Product Challenge/i,
] as const;

export type DistGuardFinding = {
  file: string;
  pattern: string;
};

function walkFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      files.push(...walkFiles(fullPath));
      continue;
    }
    files.push(fullPath);
  }

  return files;
}

function isTextLike(filePath: string): boolean {
  return /\.(html?|js|mjs|cjs|css|json|txt|map|svg|xml|webmanifest)$/i.test(
    filePath,
  );
}

export function findForbiddenDistContent(distDir: string): DistGuardFinding[] {
  const findings: DistGuardFinding[] = [];
  const files = walkFiles(distDir).filter(isTextLike);

  for (const filePath of files) {
    let content: string;
    try {
      content = readFileSync(filePath, "utf8");
    } catch {
      continue;
    }

    for (const pattern of FORBIDDEN_DIST_PATTERNS) {
      if (pattern.test(content)) {
        findings.push({
          file: relative(distDir, filePath),
          pattern: pattern.source,
        });
      }
    }
  }

  return findings;
}
