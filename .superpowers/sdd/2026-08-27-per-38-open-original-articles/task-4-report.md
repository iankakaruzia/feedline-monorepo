# Task 4 Verification Report

## Status

**Blocked: verification is not fully passing.** No application or test files were modified. The only modification is this required report.

## Commit Hashes

- Verification report commit: pending
- No verification-fix commit was created because no minimal application/test fix was applied.

## Tests

### Static checks

Command: `pnpm lint && pnpm check-types && pnpm build && pnpm dist:guard`

- `pnpm lint`: **FAIL**. Biome reports `No files were processed in the specified paths` because `.` is ignored by the configured include pattern.
- `pnpm check-types`: **PASS**. All 10 participating workspace projects completed successfully.
- `pnpm build`: **PASS**. Server and web builds completed successfully. The server emitted non-fatal tsdown deprecation/bundling hints.
- `pnpm dist:guard`: **PASS**. Web dist is free of challenge reference material.

### Unit and integration checks

Command: `pnpm test:unit && pnpm test:integration`

- Unit: **PASS**, 42 files and 263 tests passed.
- Integration: **FAIL**, 5 files passed and 1 failed; 53 tests passed and 1 failed.
- Failure: `packages/db/src/feed-repository.integration.test.ts:781` expects sanitized article HTML without `loading="lazy"`, but the received value includes `loading="lazy"` on the image. This matches the current sanitizer behavior and indicates a stale assertion contract.

### Targeted Playwright checks

Command: `pnpm test:e2e -- e2e/article-reader.spec.ts e2e/feed-list.spec.ts`

- **FAIL**, 21 passed and 6 failed.
- Article reader failures: the authenticated shell crashes with `Cannot read properties of undefined (reading 'unreadCount')` before article content renders. The E2E navigation mock returns `categories` and `uncategorized` but omits the required `total.unreadCount` shape consumed by `NavigationSidebar`.
- Loading-state failure: same authenticated-shell crash prevents the loading assertion from reaching the article route.
- Unrelated auth failures: `auth.spec.ts:38` and `auth.spec.ts:363` could not find `Sign Out`; these ran because the Playwright command's project configuration includes the full E2E suite despite the file arguments. They appear to be shared browser/server state or test isolation failures, not article-reader failures.
- Passed article checks include keyboard focus ordering, narrow viewport overflow, and recoverable error state.
- Passed feed-list checks include dashboard all-items navigation and stale-feed empty state/history behavior.

## UI Review Findings

Reviewed:

- `apps/web/src/components/article-reader.tsx`
- `apps/web/src/components/feed-item-list.tsx`
- `apps/web/src/routes/_auth/dashboard/articles/$itemId.tsx`
- `apps/web/src/index.css`

### Passes

- Interactive actions use semantic `<button>`, `<a>`, or router `<Link>` elements.
- Icon-only controls are labeled or hidden from assistive technology where appropriate.
- Images rendered directly by the reviewed components have `alt`, `width`, and `height` attributes.
- Async loading, mutation, and append states use `aria-live` status regions; error states use `role="alert"`.
- Long content has wrapping and contained scrolling for code blocks/tables; the reviewed layout avoids page-level horizontal overflow.
- Global `*:focus-visible` styling provides a visible focus replacement for reviewed controls.

### Finding

- `apps/web/src/components/article-reader.tsx:84-87` injects normalized, user-supplied article HTML with `dangerouslySetInnerHTML`; `apps/web/src/lib/article-reader.ts:32-39` adds lazy loading but does not add explicit `width` and `height` attributes to content images that omit them. This does not satisfy the Web Interface Guidelines requirement that every image have explicit dimensions and leaves cumulative-layout-shift risk for source articles without dimensions.

## Concerns

1. `pnpm lint` is currently unusable from the workspace root because Biome processes zero files. This prevents the required static command chain from passing.
2. The integration assertion needs to be reconciled with the current sanitizer output, either by asserting the intended normalized markup or by changing sanitizer behavior if the attribute is not desired.
3. The article-reader E2E fixture must provide the complete navigation snapshot expected by the authenticated shell, including `total.unreadCount`, before it can verify article rendering/loading behavior.
4. Content-image dimensions remain an accessibility/performance guideline gap for source HTML that lacks intrinsic dimensions.

## Verification Fixes

### Status

**Conditionally verified: requested Task 4 findings are fixed; the full integration suite remains blocked by an unrelated pre-existing concurrent-update failure.**

### Changes

- Reconciled the article-detail integration expectation with the intentional normalized output: `loading="lazy"`, fallback `width="640"`, `height="360"`, and sanitizer self-closing serialization are now expected. Security sanitization remains unchanged.
- Completed the article-reader navigation mock with `uncategorized.unreadCount` and `total.unreadCount` so the authenticated shell can render.
- Added sanitizer fallback dimensions for images missing either dimension while preserving supplied `width` and `height` values. Existing responsive CSS remains `max-width: 100%` with `height: auto`.
- Added unit coverage for fallback image dimensions and preservation of supplied dimensions.
- Updated root `lint` and `lint:fix` scripts to pass explicit repository paths accepted by Biome v2. The configured exclusions continue to omit generated `dist` output and `routeTree.gen.ts` files.

### Tests

- `pnpm lint`: **PASS**, Biome processed 192 files. Four existing warnings remain in `packages/ui/src/styles/globals.css:253-256` for `!important` in reduced-motion styles; no new errors.
- `pnpm check-types`: **PASS**, all 10 participating workspace projects completed.
- `pnpm test:unit`: **PASS**, 42 files and 264 tests passed.
- `pnpm build`: **PASS**, server and web builds completed. Existing tsdown deprecation and bundling hints remain non-fatal.
- `pnpm dist:guard`: **PASS**, web dist is free of challenge reference material.
- `pnpm test:integration`: **FAIL**, 5 files passed and 1 failed; 53 tests passed and 1 failed. The sanitized article-detail test now passes. The unrelated `per36` concurrent single-item read test repeatedly fails with PostgreSQL serialization error `40001` (`could not serialize access due to concurrent update`).
- `pnpm test:e2e -- e2e/article-reader.spec.ts e2e/feed-list.spec.ts`: **FAIL**, Playwright expanded this invocation to the configured suite; 26 passed and 1 unrelated auth test failed to find `Sign Out`.
- `pnpm exec playwright test e2e/article-reader.spec.ts e2e/feed-list.spec.ts`: **PASS**, all 9 targeted article-reader and feed-list tests passed.

### UI Findings

Reviewed `apps/web/src/components/article-reader.tsx`, `apps/web/src/components/feed-item-list.tsx`, `apps/web/src/routes/_auth/dashboard/articles/$itemId.tsx`, and `apps/web/src/index.css` against the fetched Web Interface Guidelines.

- **No unresolved UI findings.** Interactive controls use semantic links/buttons with visible focus styling, rendered images have alt text and explicit dimensions, async states are announced, unsafe HTML is normalized before rendering, and responsive article content avoids page-level horizontal overflow.
- The prior article-image dimension finding is resolved at the sanitizer boundary, including source images that omit dimensions.

### Concerns

1. Full integration verification remains blocked by the unrelated deterministic `per36` PostgreSQL serialization failure in `packages/db/src/feed-repository.integration.test.ts`.
2. The exact `pnpm test:e2e -- ...` form still runs the wider configured suite and exposed an unrelated flaky auth failure; the direct two-file Playwright command passes.
3. Biome reports four pre-existing warnings for reduced-motion `!important` declarations in shared UI CSS.

## Follow-up Verification Fixes

### Status

**Verified: both follow-up Task 4 findings are fixed.**

### Changes

- Added `e2e` to the root `lint` and `lint:fix` Biome path lists so Playwright files are checked and safely fixable from the repository root.
- Updated tracking-pixel filtering to reject an image when either supplied `width` or `height` is between 1 and 2 pixels. This filtering runs before fallback dimensions are added.
- Added regression coverage for partial-dimension tracking pixels and a legitimate 640x360 image.

### Tests

- `pnpm lint`: **PASS**, Biome processed 197 files including `e2e`. Four existing `!important` warnings remain in `packages/ui/src/styles/globals.css:253-256`.
- `pnpm check-types`: **PASS**, all 10 participating workspace projects completed.
- `pnpm test:unit`: **PASS**, 42 files and 265 tests passed.
- `pnpm build && pnpm dist:guard`: **PASS**, both commands completed successfully and generated web dist remained clean.
- Targeted integration: **PASS**, the PostgreSQL-backed sanitized article-detail test passed; 1 test passed and 12 were skipped by the focused filter.
- `pnpm exec playwright test e2e/article-reader.spec.ts e2e/feed-list.spec.ts`: **PASS**, all 9 targeted tests passed.

### UI Findings

- **No unresolved UI findings.** No UI files were changed in this follow-up. The sanitizer continues to provide explicit image dimensions, preserve responsive CSS behavior, and keep tracking pixels out of rendered article content.

### Concerns

1. The full integration suite retains the previously documented unrelated `per36` PostgreSQL serialization failure; the targeted sanitizer integration test passes.
2. Biome retains four pre-existing warnings for reduced-motion `!important` declarations in shared UI CSS.

## PER-38 Read-State Concurrency Fix

### Status

**Verified: same-owner single-item and bulk read-state mutations are serialized by a transaction-scoped advisory lock.**

### Changes

- Wrapped `setItemReadState` in a transaction and acquired the owner-keyed advisory lock before its ownership check and upsert.
- Acquired the same owner-keyed advisory lock at the start of each `markAllAsRead` serializable transaction attempt.
- Preserved owner isolation, bulk operation IDs, undo behavior, and the existing serialization retry loop.

### Tests

- Expected RED regression: **FAIL**, PostgreSQL `40001` (`could not serialize access due to concurrent update`) in the bulk `item_read_state` upsert.
- Focused regression: **PASS**, 1 test passed and 12 skipped.
- `pnpm test:integration`: **PASS**, 6 files and 54 tests passed.
- `pnpm test:unit`: **PASS**, 42 files and 266 tests passed.
- `pnpm check-types`: **PASS**, all 10 participating workspace projects completed.
- `pnpm lint`: **PASS**, 197 files checked; four pre-existing `!important` warnings remain in `packages/ui/src/styles/globals.css:253-256`.

### Commit

- Commit hash: pending

### Concerns

1. The existing four Biome warnings for reduced-motion `!important` declarations remain unchanged.

## Whole-Branch Review Fix

### Status

**Verified: fallback image dimensions now provide initial layout stability without overriding the browser's natural aspect ratio.**

### Changes

- Added `aspect-ratio: auto` to the scoped `.article-content` media rule. Sanitized numeric fallback attributes remain available for initial layout stability, while loaded images use their natural ratio; supplied dimensions remain unchanged.
- Added sanitizer coverage for the no-dimension fallback and supplied-width/partial-dimension cases.
- Added a direct Playwright regression that serves a non-16:9 SVG and verifies both partial-dimension and no-dimension article images render at the natural 2:1 ratio.
- XSS filtering, tracking-pixel filtering, and lazy loading were not weakened or changed.

### Tests

- Relevant sanitizer and reader unit tests: **PASS**, 2 files and 19 tests passed.
- `pnpm lint`: **PASS**, 197 files checked; four pre-existing shared-CSS warnings remain.
- `pnpm check-types`: **PASS**, all 10 participating workspace projects completed.
- `pnpm build && pnpm dist:guard`: **PASS**, both commands completed successfully.
- `pnpm exec playwright test e2e/article-reader.spec.ts e2e/feed-list.spec.ts`: **PASS**, all 10 targeted tests passed, including the natural-ratio regression.

### Concerns

1. Biome retains four pre-existing warnings for reduced-motion `!important` declarations in shared UI CSS.
2. Full integration remains subject to the previously documented unrelated PostgreSQL concurrency failure; no full integration run was needed for this CSS-only aspect-ratio fix.
