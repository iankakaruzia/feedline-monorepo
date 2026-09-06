# PER-44 Guest Conversion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the ungated guest evaluation journey, add contextual account conversion, and migrate guest-owned private data on account linking.

**Architecture:** A pure owner-scoped conversion state store and authenticated React provider coordinate milestone prompts without adding server state. A database-owned transfer service implements the PER-24 merge contract in one transaction and Better Auth's anonymous plugin invokes it before completing account linking.

**Tech Stack:** React 19, TanStack Router, TanStack Query, Better Auth 1.6.25, Drizzle ORM, PostgreSQL, Vitest, Playwright, Biome.

## Global Constraints

- Browsing, category/feed filtering, search, article reading, read state, and Standard/Compact/Split layouts remain available to guests without a sign-up gate.
- Show the milestone prompt after the first article read or first layout change and at most once per guest owner and browser session.
- Guest feed management is read-only; registered feed management remains unchanged.
- Account conversion follows the PER-24 merge order and rolls back all private-data changes on failure.
- Use real links for navigation, 44px controls, visible focus, polite announcements, and reduced-motion-safe opacity only.
- Follow test-driven development: every production behavior begins with a focused failing test.

---

### Task 1: Pure Guest Conversion State

**Files:**
- Create: `apps/web/src/lib/guest-conversion-state.ts`
- Create: `apps/web/src/lib/guest-conversion-state.test.ts`

**Interfaces:**
- Produces: `GuestConversionMilestone`, `GuestConversionStore`, and `createGuestConversionStore(storage?)`.
- Consumers call `record(ownerId, milestone)`, `dismiss(ownerId)`, and `shouldShow(ownerId)`.

- [ ] **Step 1: Write failing owner-scoping and milestone tests**

```ts
import { describe, expect, it } from "vitest";
import { createGuestConversionStore } from "./guest-conversion-state";

describe("guest conversion state", () => {
  it("shows after the first qualifying milestone and stays dismissed", () => {
    const storage = new MapStorage();
    const store = createGuestConversionStore(storage);

    expect(store.shouldShow("guest-a")).toBe(false);
    store.record("guest-a", "layout-change");
    expect(store.shouldShow("guest-a")).toBe(true);
    store.dismiss("guest-a");
    store.record("guest-a", "article-read");

    expect(store.shouldShow("guest-a")).toBe(false);
    expect(store.shouldShow("guest-b")).toBe(false);
  });
});
```

- [ ] **Step 2: Run the focused test and confirm RED**

Run: `pnpm test:unit -- apps/web/src/lib/guest-conversion-state.test.ts`

Expected: FAIL because `guest-conversion-state` does not exist.

- [ ] **Step 3: Implement the minimal versioned store**

```ts
export type GuestConversionMilestone = "article-read" | "layout-change";

export type GuestConversionStore = {
  record(ownerId: string, milestone: GuestConversionMilestone): void;
  dismiss(ownerId: string): void;
  shouldShow(ownerId: string): boolean;
};

export function createGuestConversionStore(
  storage?: Pick<Storage, "getItem" | "setItem">,
): GuestConversionStore {
  // Use feedline:guest-conversion:v1:<ownerId>; catch storage errors and
  // retain equivalent state in a module-local Map.
}
```

- [ ] **Step 4: Add and pass fallback-storage tests**

Add a storage double whose methods throw. Assert milestone, dismissal, repeated events, empty owner IDs, and owner rotation remain safe and deterministic.

Run: `pnpm test:unit -- apps/web/src/lib/guest-conversion-state.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/guest-conversion-state.ts apps/web/src/lib/guest-conversion-state.test.ts
git commit -m "feat(web): add guest conversion milestone state"
```

---

### Task 2: Conversion Provider, Prompt, and Safe Handoff

**Files:**
- Create: `apps/web/src/components/guest-conversion-provider.tsx`
- Create: `apps/web/src/components/guest-conversion-prompt.tsx`
- Modify: `apps/web/src/components/app-shell.tsx`
- Modify: `apps/web/src/lib/return-path.ts`
- Modify: `apps/web/src/lib/return-path.test.ts`
- Modify: `apps/web/src/routes/_auth/route.tsx`

**Interfaces:**
- Produces: `GuestConversionProvider`, `useGuestConversion()`, and `buildCurrentReturnPath(location)`.
- Context value exposes stable `recordArticleRead()` and `recordLayoutChange()` callbacks.

- [ ] **Step 1: Write failing return-path and guest-context tests**

```ts
expect(
  buildCurrentReturnPath({ pathname: "/search", searchStr: "?q=react" }),
).toBe("/search?q=react");
expect(
  buildCurrentReturnPath({ pathname: "//evil.example", searchStr: "" }),
).toBe("/dashboard");
```

Run: `pnpm test:unit -- apps/web/src/lib/return-path.test.ts`

Expected: FAIL because `buildCurrentReturnPath` is missing.

- [ ] **Step 2: Implement and pass safe current-path construction**

Join pathname and search text, then pass the result through `getSafeReturnPath`. Do not read `window.location` in this helper.

Run: `pnpm test:unit -- apps/web/src/lib/return-path.test.ts`

Expected: PASS.

- [ ] **Step 3: Implement provider and inline prompt**

```ts
type GuestConversionContextValue = {
  recordArticleRead(): void;
  recordLayoutChange(): void;
};
```

Derive `ownerId` and `isGuest` from `_auth` route context. Initialize the pure store lazily, expose memoized callbacks, and update local visibility only for verified anonymous sessions. Render the callout under the app header with heading “Keep Your Reading Line,” the approved benefits copy, `<Link to="/login" search={{ returnTo }}>Create Account</Link>`, and an accessible dismiss button.

- [ ] **Step 4: Mount provider and verify static checks**

Wrap authenticated shell content in `GuestConversionProvider`; keep the prompt between the header and sidebar/content row. Do not move focus when it appears.

Run: `pnpm --filter web check-types`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/guest-conversion-provider.tsx apps/web/src/components/guest-conversion-prompt.tsx apps/web/src/components/app-shell.tsx apps/web/src/lib/return-path.ts apps/web/src/lib/return-path.test.ts apps/web/src/routes/_auth/route.tsx
git commit -m "feat(web): add contextual guest conversion prompt"
```

---

### Task 3: Emit Meaningful Engagement Milestones

**Files:**
- Modify: `apps/web/src/components/feed-item-list.tsx`
- Modify: `apps/web/src/lib/use-layout-preference.ts`
- Modify: `apps/web/src/lib/layout-preference.test.ts`

**Interfaces:**
- Consumes: `useGuestConversion()` from Task 2.
- Produces no new global API; existing read and layout behavior remains unchanged.

- [ ] **Step 1: Write a failing layout intent test**

Extract or extend a pure layout-change guard so the test proves an unchanged selection emits nothing and a changed selection emits one conversion event.

Run: `pnpm test:unit -- apps/web/src/lib/layout-preference.test.ts`

Expected: FAIL on the new milestone assertion.

- [ ] **Step 2: Wire layout milestones**

Call `recordLayoutChange()` only when the user selects a different preferred layout. Do not trigger on hydration, responsive Split fallback, query refresh, or failed no-op selection.

- [ ] **Step 3: Wire article-read milestones**

In `setReadStateMutation.onSuccess`, call `recordArticleRead()` only when `input.isRead === true`. Bulk “Mark all as read” does not count as opening an article.

- [ ] **Step 4: Run focused web tests**

Run: `pnpm test:unit -- apps/web/src/lib/layout-preference.test.ts apps/web/src/components/feed-item-list.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/feed-item-list.tsx apps/web/src/lib/use-layout-preference.ts apps/web/src/lib/layout-preference.test.ts
git commit -m "feat(web): trigger conversion after guest engagement"
```

---

### Task 4: Guest Account Menu and Read-Only Feeds

**Files:**
- Create: `apps/web/src/components/guest-feeds-view.tsx`
- Modify: `apps/web/src/components/user-menu.tsx`
- Modify: `apps/web/src/routes/_auth/feeds.tsx`
- Create: `apps/web/src/lib/guest-presentation.ts`
- Create: `apps/web/src/lib/guest-presentation.test.ts`

**Interfaces:**
- Produces: `getGuestPresentation(session)` returning `{ isGuest, label }`.
- `GuestFeedsView` consumes subscription/health query results and `returnTo`; it owns no mutation hooks.

- [ ] **Step 1: Write failing guest-presentation tests**

```ts
expect(getGuestPresentation({ id: "g", isAnonymous: true })).toEqual({
  isGuest: true,
  label: "Guest",
});
expect(getGuestPresentation({ id: "u", name: "Ada" })).toEqual({
  isGuest: false,
  label: "Ada",
});
```

Run: `pnpm test:unit -- apps/web/src/lib/guest-presentation.test.ts`

Expected: FAIL because the helper does not exist.

- [ ] **Step 2: Implement and pass guest presentation**

Use only `isAnonymous === true`; never infer guest status from name or email.

- [ ] **Step 3: Add the guest menu branch**

For guests, label the trigger “Guest,” include the Create Account link with the current safe return path, and retain Sign Out. For registered users, preserve the current account label, email, and sign-out behavior. Change loading ellipses to `…` where touched.

- [ ] **Step 4: Extract the read-only guest feeds view**

Render the curated feed list, source metadata, and health summaries without add, retry, category, rename, remove, preference, or deletion controls. Render an inline account invitation. Branch before registered mutation hooks by moving registered management into a child component so guest renders do not initialize mutation state.

- [ ] **Step 5: Run unit, types, and lint**

Run:

```bash
pnpm test:unit -- apps/web/src/lib/guest-presentation.test.ts
pnpm --filter web check-types
pnpm exec biome check apps/web/src/components/user-menu.tsx apps/web/src/components/guest-feeds-view.tsx apps/web/src/routes/_auth/feeds.tsx apps/web/src/lib/guest-presentation.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/guest-feeds-view.tsx apps/web/src/components/user-menu.tsx apps/web/src/routes/_auth/feeds.tsx apps/web/src/lib/guest-presentation.ts apps/web/src/lib/guest-presentation.test.ts
git commit -m "feat(web): make guest feed management read only"
```

---

### Task 5: Transactional Guest Account Transfer

**Files:**
- Create: `packages/db/src/guest-account-transfer.ts`
- Create: `packages/db/src/guest-account-transfer.test.ts`
- Create: `packages/db/src/guest-account-transfer.integration.test.ts`
- Modify: `packages/db/src/index.ts`

**Interfaces:**
- Produces:

```ts
export type GuestAccountTransferInput = {
  guestOwnerId: string;
  targetOwnerId: string;
};

export type GuestAccountTransferService = {
  transfer(input: GuestAccountTransferInput): Promise<void>;
};

export function createGuestAccountTransferService(
  database: Database,
  options?: { afterStep?: (step: GuestTransferStep) => void | Promise<void> },
): GuestAccountTransferService;
```

- [ ] **Step 1: Write failing pure merge tests**

Cover distinct-owner validation, normalized category mapping, subscription guest-value precedence, read-state OR/latest date, and default-preference detection.

Run: `pnpm test:unit -- packages/db/src/guest-account-transfer.test.ts`

Expected: FAIL because the transfer helpers do not exist.

- [ ] **Step 2: Implement pure deterministic merge helpers**

Keep helpers free of database access. Define “more specific refresh interval” explicitly: a guest non-zero interval wins when the target is manual (`0`) or the guest interval is shorter; guest manual does not replace an automatic target interval.

Run: `pnpm test:unit -- packages/db/src/guest-account-transfer.test.ts`

Expected: PASS.

- [ ] **Step 3: Write failing full-transfer integration tests**

Seed source and target users plus rows in category, subscription, item read state, bookmark, preference, and reading activity. Assert all PER-24 collision outcomes and that canonical feed/item IDs remain unchanged.

Run: `pnpm test:integration -- packages/db/src/guest-account-transfer.integration.test.ts`

Expected: FAIL because `transfer` is not implemented.

- [ ] **Step 4: Implement owner locks and category/subscription merge**

Within one `database.transaction`, lock both user rows in ascending ID order, serialize both owners' private mutations, map category collisions, allocate guest-only positions after target categories, remap subscription categories, and resolve `(owner_id, feed_id)` collisions before deleting source rows.

- [ ] **Step 5: Implement state, bookmark, activity, and preference merge**

Use set-based inserts/upserts where possible. Resolve unique constraints before owner changes. Delete or move every guest private row so Better Auth can safely delete the anonymous user after commit. Update target `lastActiveAt`.

- [ ] **Step 6: Add rollback injection and prove atomicity**

Have `afterStep` throw after categories and after activity in separate tests. Query from a fresh DB connection and assert both owners exactly match their pre-transfer snapshots.

Run: `pnpm test:integration -- packages/db/src/guest-account-transfer.integration.test.ts`

Expected: PASS.

- [ ] **Step 7: Type-check and commit**

```bash
pnpm --filter @feedline-monorepo/db check-types
git add packages/db/src/guest-account-transfer.ts packages/db/src/guest-account-transfer.test.ts packages/db/src/guest-account-transfer.integration.test.ts packages/db/src/index.ts
git commit -m "feat(db): migrate guest data during account linking"
```

---

### Task 6: Better Auth Account-Link Hook

**Files:**
- Modify: `packages/auth/src/index.ts`
- Modify: `apps/server/src/app.integration.test.ts`

**Interfaces:**
- Consumes: `GuestAccountTransferService` from Task 5.
- Extends `createAuth({ email?, guestAccountTransfer? })` for test injection.

- [ ] **Step 1: Replace the placeholder linking assertion with failing migration tests**

For sign-up and sign-in with an anonymous cookie, assert the target user owns transferred category/preferences/read state and the anonymous identity is removed. Add an injected transfer rejection test asserting a non-success response and intact guest rows.

Run: `pnpm test:integration -- apps/server/src/app.integration.test.ts -t "anonymous account"`

Expected: FAIL because the hook is not configured.

- [ ] **Step 2: Configure Better Auth's anonymous linking callback**

```ts
anonymous({
  onLinkAccount: async ({ anonymousUser, newUser }) => {
    await guestAccountTransfer.transfer({
      guestOwnerId: anonymousUser.user.id,
      targetOwnerId: newUser.user.id,
    });
  },
})
```

Remove `disableDeleteAnonymousUser: true`. Better Auth's default behavior deletes the anonymous identity only after `onLinkAccount` resolves; a thrown callback error preserves the source identity.

- [ ] **Step 3: Pass integration and package type checks**

Run:

```bash
pnpm test:integration -- apps/server/src/app.integration.test.ts -t "anonymous account"
pnpm --filter @feedline-monorepo/auth check-types
pnpm --filter server check-types
```

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/auth/src/index.ts apps/server/src/app.integration.test.ts
git commit -m "feat(auth): transfer guest data when linking accounts"
```

---

### Task 7: Full Guest Journey and Final Verification

**Files:**
- Create: `e2e/guest-conversion.spec.ts`
- Modify: files from Tasks 1–6 only when a new lower-level failing test reproduces an integration defect

**Interfaces:**
- Exercises the public product contract only; it does not call internal conversion helpers.

- [ ] **Step 1: Write the failing fresh-context Playwright journey**

Cover landing guest entry, all/category/feed navigation, title/description search, layout switch and reload, article read, milestone prompt appearance/dismissal, read-only Feeds, sign-up handoff, and post-conversion state.

Run: `pnpm test:e2e -- e2e/guest-conversion.spec.ts`

Expected: FAIL at the first not-yet-correct integrated behavior.

- [ ] **Step 2: Fix only integration defects exposed by the journey**

For every defect, add or refine the smallest lower-level failing test first, then change production code and rerun both focused tests.

- [ ] **Step 3: Run affected UI review**

Inspect guest dashboard and Feeds at mobile and desktop widths. Verify no horizontal overflow, hidden focused elements, inaccessible icon controls, missing labels, or motion without reduced-motion handling.

- [ ] **Step 4: Run complete verification**

```bash
pnpm lint
pnpm check-types
pnpm test:unit
pnpm build
pnpm dist:guard
pnpm test:integration
pnpm test:e2e
```

Expected: every command exits 0 with no introduced warnings.

- [ ] **Step 5: Check final diff and commit**

```bash
git diff --check
git status --short
git add e2e/guest-conversion.spec.ts
git commit -m "test(e2e): cover the complete guest conversion journey"
```
