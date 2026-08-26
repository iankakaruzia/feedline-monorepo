# Mixed-Source Feed List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `/dashboard` a performant, accessible chronological All Items feed with stable cursor pagination, while moving existing feed management to `/feeds`.

**Architecture:** Add a repository-owned keyset query and opaque cursor codec, expose it through protected `ingestion.items`, and render accumulated pages in a focused dashboard component. Move the current management component to `/feeds` with behavior unchanged, then update sidebar navigation and generated route metadata.

**Tech Stack:** TypeScript, Drizzle/PostgreSQL, Hono/tRPC, React 19, TanStack Query, TanStack Router, Tailwind v4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-08-26-per-41-mixed-source-feed-list-design.md`

## Global Constraints

- Linear is the source of truth for requirements, guidance, and data definitions.
- Every private query uses the server-derived `ownerId`; client-supplied owner IDs are not accepted.
- List queries select no `contentHtml` and use bounded pages.
- Dated items sort before undated items; all ties use deterministic keyset fields.
- Read/unread state is conveyed by more than color and remains accessible to assistive technology.
- Use semantic buttons, links, headings, lists, landmarks, visible focus, live announcements, and reduced-motion-safe behavior.
- Existing feed-management mutation behavior must remain unchanged after moving to `/feeds`.
- Do not add a new dependency unless the existing stack cannot satisfy the requirement.

---

### Task 1: Define And Test Cursor Ordering

**Files:**
- Create: `packages/db/src/item-pagination.ts`
- Test: `packages/db/src/item-pagination.test.ts`

**Interfaces:**
- Produces `ITEM_PAGE_SIZE`, `ItemPageInput`, `ItemPageCursor`, `encodeItemCursor`, `decodeItemCursor`, `itemPageInputSchema`, and `itemPageCursorSchema` for the repository and API layers.
- Cursor sort keys are `{ hasPublishedAt: boolean; publishedAt: string | null; receivedAt: string; id: string }`.

- [ ] **Step 1: Write failing tests** for encoding round trips, dated and undated cursor payloads, malformed base64/JSON, invalid UUIDs, invalid dates, and page-size bounds.

```ts
it("round trips a dated cursor without exposing its object shape", () => {
  const cursor = encodeItemCursor({
    hasPublishedAt: true,
    publishedAt: "2026-08-26T12:00:00.000Z",
    receivedAt: "2026-08-26T12:01:00.000Z",
    id: "00000000-0000-0000-0000-000000000001",
  });
  expect(cursor).not.toContain("publishedAt");
  expect(decodeItemCursor(cursor)).toMatchObject({ hasPublishedAt: true });
});

it("rejects malformed cursors and out-of-range limits", () => {
  expect(() => decodeItemCursor("not-a-cursor")).toThrow();
  expect(itemCursorSchema.safeParse({ limit: 0 }).success).toBe(false);
  expect(itemCursorSchema.safeParse({ limit: 1000 }).success).toBe(false);
});
```

- [ ] **Step 2: Run the focused test and verify it fails** because the pagination module does not exist.

Run: `pnpm exec vitest run packages/db/src/item-pagination.test.ts --config vitest.unit.config.ts`

- [ ] **Step 3: Implement the minimal codec and schema** using URL-safe base64 JSON, strict Zod validation, and a fixed page-size maximum.

- [ ] **Step 4: Run the focused test and verify it passes**.

- [ ] **Step 5: Commit the pagination contract**.

```bash
git add packages/db/src/item-pagination.ts packages/db/src/item-pagination.test.ts
git commit -m "feat: add item pagination cursor contract"
```

### Task 2: Add The Owner-Scoped Repository Query

**Files:**
- Modify: `packages/db/src/feed-repository.ts`
- Test: `packages/db/src/feed-repository.test.ts`
- Test: `packages/db/src/feed-repository.integration.test.ts`

**Interfaces:**
- Consumes `ItemPageInput`, `ItemPageCursor`, and `encodeItemCursor` from `item-pagination.ts`.
- Produces `feedRepository.listItems(ownerId, input)` returning `{ items, nextCursor }` with the list item shape from the spec.

- [ ] **Step 1: Add a unit test for the ordering comparator/helper** covering repeated publication timestamps, received-time ties, IDs as the final tie-breaker, and null publication dates after dated rows.

- [ ] **Step 2: Run that focused unit test and verify it fails** because the repository ordering helper is absent.

Run: `pnpm exec vitest run packages/db/src/feed-repository.test.ts --config vitest.unit.config.ts`

- [ ] **Step 3: Add the repository query** with owner-scoped subscription joins, an owner-scoped left join to `itemReadState`, list-only projection, deterministic `publishedAt`/`receivedAt`/`id` ordering, strict cursor predicates, and `limit + 1` fetching to determine `nextCursor`.

- [ ] **Step 4: Add PostgreSQL integration coverage** for custom titles, missing metadata, read state, owner isolation, repeated timestamps, dated/undated page boundaries, empty results, and no duplicate IDs across successive pages.

- [ ] **Step 5: Run the repository tests and verify they pass**.

Run: `pnpm exec vitest run packages/db/src/feed-repository.test.ts packages/db/src/feed-repository.integration.test.ts --config vitest.integration.config.ts`

- [ ] **Step 6: Commit the repository query**.

```bash
git add packages/db/src/feed-repository.ts packages/db/src/feed-repository.test.ts packages/db/src/feed-repository.integration.test.ts
git commit -m "feat: query mixed feed items with cursors"
```

### Task 3: Expose The Items API

**Files:**
- Modify: `packages/api/src/routers/ingestion.ts`
- Test: `packages/api/src/routers/ingestion-router.test.ts`

**Interfaces:**
- Consumes `feedRepository.listItems`, `itemPageInputSchema`, and `itemPageCursorSchema`.
- Produces protected `trpc.ingestion.items.queryOptions(input)` with the repository response and plain `BAD_REQUEST` handling for invalid cursors.

- [ ] **Step 1: Write failing router tests** asserting the server uses `ctx.ownerId`, accepts a valid cursor/limit, rejects a malformed cursor, and does not accept an owner ID input.

```ts
it("queries items for the protected owner and rejects client owner IDs", async () => {
  const result = await caller.ingestion.items({ limit: 20 });
  expect(result.items).toEqual(expect.any(Array));
  await expect(caller.ingestion.items({ ownerId: "other-owner" } as never)).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
});
```

- [ ] **Step 2: Run the focused API test and verify it fails** because `ingestion.items` is not defined.

- [ ] **Step 3: Implement the protected procedure** with the shared input schema and map invalid cursor errors to a safe `TRPCError` message.

- [ ] **Step 4: Run the focused API test and verify it passes**.

- [ ] **Step 5: Commit the API procedure**.

```bash
git add packages/api/src/routers/ingestion.ts packages/api/src/routers/ingestion-router.test.ts
git commit -m "feat: expose paginated feed items API"
```

### Task 4: Move Management To `/feeds`

**Files:**
- Create: `apps/web/src/routes/_auth/feeds.tsx`
- Modify: `apps/web/src/routes/_auth/dashboard.tsx`
- Regenerate: `apps/web/src/routeTree.gen.ts`

**Interfaces:**
- Preserves all existing management controls, mutations, dialogs, focus refs, and preference behavior under `/_auth/feeds`.
- `/dashboard` becomes available for the feed-list component in Task 5.

- [ ] **Step 1: Move the existing dashboard route implementation into `feeds.tsx`** without changing its mutation or rendering logic.

- [ ] **Step 2: Replace `dashboard.tsx` with a minimal route component placeholder** that renders a titled reading-surface container for the next task.

- [ ] **Step 3: Regenerate the TanStack route tree** using the repository’s normal Vite/router generation command, and confirm both routes compile.

- [ ] **Step 4: Run the existing categories and auth browser tests** to verify management behavior remains available at `/feeds`.

Run: `pnpm exec playwright test e2e/categories.spec.ts e2e/auth.spec.ts`

- [ ] **Step 5: Commit the route split**.

```bash
git add apps/web/src/routes/_auth/dashboard.tsx apps/web/src/routes/_auth/feeds.tsx apps/web/src/routeTree.gen.ts
git commit -m "feat: move feed management to feeds route"
```

### Task 5: Build The Dashboard Feed List UI

**Files:**
- Create: `apps/web/src/components/feed-item-list.tsx`
- Create: `apps/web/src/lib/feed-items.ts`
- Test: `apps/web/src/lib/feed-items.test.ts`
- Modify: `apps/web/src/routes/_auth/dashboard.tsx`

**Interfaces:**
- Consumes `trpc.ingestion.items` and the generated item response type.
- Produces `FeedItemList` with initial loading, append loading, retry, empty, end, and accessible live-state behavior.

- [ ] **Step 1: Write failing pure-helper tests** for relative/full date formatting, plain-text excerpt fallback, source-title fallback, favicon URL fallback, and deduplicating appended pages.

```ts
it("deduplicates rows when a repeated page contains an existing item", () => {
  expect(appendUniqueItems([{ id: "a" }], [{ id: "a" }, { id: "b" }])).toEqual([
    { id: "a" },
    { id: "b" },
  ]);
});
```

- [ ] **Step 2: Run the focused helper test and verify it fails** because the helper module is absent.

- [ ] **Step 3: Implement the helpers and feed row component** with semantic `<ul>/<li>`, `<time>`, real article anchors, 20px image dimensions, lazy loading for non-initial rows, `onError` favicon fallback, `min-w-0`, accessible read-state text, and explicit hover/focus states.

- [ ] **Step 4: Implement page accumulation** with one first-page query, guarded Load more requests using the current cursor, functional state updates, duplicate removal, and preserved existing rows on append failure.

- [ ] **Step 5: Add skeleton, empty, error, end, and live-region markup** using “Loading…” copy and a `/feeds` link for the empty state. Keep the control touch target at least 44px.

- [ ] **Step 6: Run helper tests and web typecheck**.

Run: `pnpm exec vitest run apps/web/src/lib/feed-items.test.ts --config vitest.unit.config.ts && pnpm --filter web check-types`

- [ ] **Step 7: Commit the dashboard list**.

```bash
git add apps/web/src/components/feed-item-list.tsx apps/web/src/lib/feed-items.ts apps/web/src/lib/feed-items.test.ts apps/web/src/routes/_auth/dashboard.tsx
git commit -m "feat: render paginated dashboard feed list"
```

### Task 6: Update Navigation And Browser Coverage

**Files:**
- Modify: `apps/web/src/components/navigation-sidebar.tsx`
- Modify: `e2e/smoke.spec.ts`
- Create: `e2e/feed-list.spec.ts`

**Interfaces:**
- Navigation exposes `/dashboard` as “All Items” and `/feeds` as “Feeds” while retaining category/feed orientation.
- Browser tests exercise the visible product contract rather than implementation details.

- [ ] **Step 1: Add failing browser assertions** for the All Items and Feeds destinations, item metadata, Load more append, empty state, and accessible labels.

- [ ] **Step 2: Run the focused browser test and verify it fails** against the current sidebar/list behavior.

Run: `pnpm exec playwright test e2e/feed-list.spec.ts`

- [ ] **Step 3: Update sidebar links and active states** using `<Link>`, `aria-current`, icon labels, and the existing collapsed/mobile behavior.

- [ ] **Step 4: Complete browser fixtures/assertions** for slow append, end-of-list, broken favicon, and 100+ rows without duplicate IDs.

- [ ] **Step 5: Run the focused browser tests and verify they pass**.

- [ ] **Step 6: Commit navigation and browser coverage**.

```bash
git add apps/web/src/components/navigation-sidebar.tsx e2e/smoke.spec.ts e2e/feed-list.spec.ts
git commit -m "test: cover dashboard feed browsing"
```

### Task 7: Run Full Verification And UI Audit

**Files:**
- Modify: any implementation files required by verification failures only.

- [ ] **Step 1: Run lint and typecheck**.

Run: `pnpm exec biome check --changed --since main && pnpm check-types`

- [ ] **Step 2: Run unit, targeted integration, build, and distribution checks**.

Run: `pnpm test:unit && pnpm test:integration && pnpm build && pnpm dist:guard`

- [ ] **Step 3: Run the full Playwright suite**.

Run: `pnpm test:e2e`

- [ ] **Step 4: Review the changed UI files against the fetched Web Interface Guidelines** for semantic controls, focus visibility, live states, long-content handling, lazy images, responsive overflow, and reduced motion.

- [ ] **Step 5: Fix any verified regressions with a failing test first**, rerun the affected command, then rerun the full relevant gate.

- [ ] **Step 6: Inspect final status and diff** without modifying unrelated user changes.

Run: `git status --short && git diff --check && git log --oneline -8`
