# Isolated Session-Scoped Guest State Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Provide a server-owned, resumable anonymous session that isolates guest state, expires safely, and can be entered from the landing page.

**Architecture:** Add `POST /api/guest` at the Hono server boundary. It derives the current session from the request cookie, resumes an existing anonymous session, rejects authenticated sessions, or delegates creation to Better Auth's anonymous endpoint. Guest cookies are rewritten to browser-session cookies while the database-backed inactivity policy remains unchanged.

**Tech Stack:** Hono, Better Auth 1.6.25 anonymous plugin, Drizzle/PostgreSQL, React 19, TanStack Router, Playwright, Vitest.

**Spec:** `docs/superpowers/specs/2026-09-02-per-43-isolated-guest-state-design.md`

## Global Constraints

- PER-46 owns curated feed/category seeding; do not add fixtures or seed calls here.
- Every private server query derives ownership from the verified Better Auth session; never accept a browser-supplied owner or guest ID.
- Guest retention is 24 hours of server-maintained inactivity, not client-controlled storage.
- Guest creation errors must not expose identity, credentials, or internal implementation details.
- Browser requests use `credentials: "include"`.
- Preserve accessible controls, visible keyboard focus, responsive layout, and actionable live errors.

---

### Task 1: Guest Cookie And Entry Decision Helpers

**Files:**
- Create: `apps/server/src/guest-session.ts`
- Test: `apps/server/src/guest-session.test.ts`

**Interfaces:**
- Produces `stripPersistentCookieAttributes(setCookie: string): string`, which removes only `Expires` and `Max-Age` cookie attributes.
- Produces `guestEntryDecision(session: { user: { isAnonymous?: boolean | null } } | null | undefined): "resume" | "reject-authenticated" | "create"`.

- [ ] **Step 1: Write failing unit tests**

```ts
import { describe, expect, it } from "vitest";
import {
  guestEntryDecision,
  stripPersistentCookieAttributes,
} from "./guest-session";

describe("guest session helpers", () => {
  it("removes persistent cookie attributes without changing security attributes", () => {
    expect(
      stripPersistentCookieAttributes(
        "better-auth.session_token=token; Max-Age=2592000; Path=/; Expires=Wed, 30 Sep 2026 12:00:00 GMT; HttpOnly; SameSite=Lax",
      ),
    ).toBe(
      "better-auth.session_token=token; Path=/; HttpOnly; SameSite=Lax",
    );
  });

  it.each([
    [undefined, "create"],
    [null, "create"],
    [{ user: { isAnonymous: true } }, "resume"],
    [{ user: { isAnonymous: false } }, "reject-authenticated"],
  ])("chooses %s for %o", (session, expected) => {
    expect(guestEntryDecision(session as never)).toBe(expected);
  });
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `pnpm exec vitest run --config vitest.unit.config.ts apps/server/src/guest-session.test.ts`

Expected: FAIL because the helper module does not exist.

- [ ] **Step 3: Implement the minimal pure helpers**

Use a case-insensitive attribute regex that removes an attribute and its value up to the next semicolon, then normalize duplicate whitespace and trailing semicolons. Do not remove `Path`, `HttpOnly`, `Secure`, `SameSite`, or the cookie value. Treat only `isAnonymous === true` as resumable guest state.

- [ ] **Step 4: Run the focused test and verify it passes**

Run: `pnpm exec vitest run --config vitest.unit.config.ts apps/server/src/guest-session.test.ts`

Expected: PASS.

- [ ] **Step 5: Run type checking for the server**

Run: `pnpm --filter server check-types`

Expected: PASS.

### Task 2: Server-Owned Guest Entry Endpoint

**Files:**
- Modify: `apps/server/src/app.ts:54-64`
- Modify: `apps/server/src/guest-session.ts`
- Test: `apps/server/src/app.integration.test.ts`

**Interfaces:**
- `POST /api/guest` returns `200` with the Better Auth session JSON when resuming or creating a guest.
- `POST /api/guest` returns `409` with `{ message: "Sign out before entering guest mode." }` for a registered session.
- Creation delegates to `auth.handler` for `/api/auth/sign-in/anonymous`, forwarding request headers and preserving Better Auth's response status/body.

- [ ] **Step 1: Add failing integration tests**

Add tests covering:

```ts
it("creates a guest with a browser-session cookie", async () => {
  const response = await authRequest("/api/guest", { method: "POST" });
  expect(response.status).toBe(200);
  const cookie = sessionCookie(response);
  expect(cookie).toBeTruthy();
  expect(response.headers.get("set-cookie")).not.toMatch(/expires|max-age/i);

  const body = (await response.json()) as { user: { isAnonymous: boolean } };
  expect(body.user.isAnonymous).toBe(true);
});

it("resumes the current guest instead of creating another owner", async () => {
  const created = await authRequest("/api/guest", { method: "POST" });
  const cookie = sessionCookie(created);
  const first = (await created.clone().json()) as { user: { id: string } };
  const resumed = await authRequest("/api/guest", {
    method: "POST",
    headers: { cookie: cookie ?? "" },
  });
  expect(resumed.status).toBe(200);
  expect((await resumed.json()).user.id).toBe(first.user.id);
});

it("does not replace a registered session", async () => {
  const registered = await authRequest("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({
      name: "Registered User",
      email: `guest-conflict-${randomUUID()}@example.com`,
      password: "correct horse battery staple",
    }),
  });
  const response = await authRequest("/api/guest", {
    method: "POST",
    headers: { cookie: sessionCookie(registered) ?? "" },
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    message: "Sign out before entering guest mode.",
  });
});
```

Also verify that a signed-out/expired cookie creates a new owner and that two independent cookies cannot read each other's `privateData` owner ID.

- [ ] **Step 2: Run the focused integration tests and verify they fail**

Run: `pnpm exec vitest run --config vitest.integration.config.ts apps/server/src/app.integration.test.ts -t "guest"`

Expected: FAIL because `/api/guest` is not registered.

- [ ] **Step 3: Implement the endpoint**

In `app.ts`, before the auth wildcard route, add:

```ts
app.post("/api/guest", async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  const decision = guestEntryDecision(session);

  if (decision === "resume") return c.json(session);
  if (decision === "reject-authenticated") {
    return c.json({ message: "Sign out before entering guest mode." }, 409);
  }

  const response = await auth.handler(
    new Request(new URL("/api/auth/sign-in/anonymous", c.req.url), {
      method: "POST",
      headers: c.req.raw.headers,
      body: "{}",
    }),
  );
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return c.json({ message: "Unable to start guest mode." }, 503);

  const headers = new Headers(response.headers);
  headers.set("set-cookie", stripPersistentCookieAttributes(setCookie));
  return new Response(response.body, {
    status: response.status,
    headers,
  });
});
```

Keep the existing `/api/auth/*` handler unchanged. The endpoint must not accept a body, query owner, or custom session identifier.

- [ ] **Step 4: Run the focused integration tests and verify they pass**

Run: `pnpm exec vitest run --config vitest.integration.config.ts apps/server/src/app.integration.test.ts -t "guest"`

Expected: PASS.

- [ ] **Step 5: Run API and server checks**

Run: `pnpm --filter @feedline-monorepo/api check-types && pnpm --filter server check-types`

Expected: PASS.

### Task 3: Landing-Page Guest Entry UI

**Files:**
- Create: `apps/web/src/components/guest-entry-button.tsx`
- Modify: `apps/web/src/routes/index.tsx:26-49`
- Test: `apps/web/src/components/guest-entry-button.test.tsx`

**Interfaces:**
- `GuestEntryButton` renders an accessible `Try as Guest` action, calls `POST /api/guest` with `credentials: "include"`, navigates to `/dashboard` after a successful response, and exposes failures through an `aria-live` alert.

- [ ] **Step 1: Write the failing component test**

Mock `fetch` and the router navigation. Assert the button sends `POST` with credentials, disables during the request, navigates only on `200`, and renders a recoverable error for a non-OK response.

- [ ] **Step 2: Run the focused component test and verify it fails**

Run: `pnpm exec vitest run --config vitest.unit.config.ts apps/web/src/components/guest-entry-button.test.tsx`

Expected: FAIL because the component does not exist.

- [ ] **Step 3: Implement the button and add it to the landing page**

Use a normal button for the action, a specific label (`Try as Guest`), a loading label ending in `…`, and an `aria-live="polite"` error region. Keep the existing health check intact and do not add client-side guest IDs or localStorage state. Navigate with TanStack Router only after the endpoint returns `response.ok`.

- [ ] **Step 4: Run the focused component test and type checks**

Run: `pnpm exec vitest run --config vitest.unit.config.ts apps/web/src/components/guest-entry-button.test.tsx && pnpm --filter web check-types`

Expected: PASS.

### Task 4: End-To-End Security And Recovery Verification

**Files:**
- Modify: `e2e/auth.spec.ts`
- Modify: `README.md` in the guest-session behavior/configuration section if one exists; otherwise add a short “Guest sessions” section near authentication.

- [ ] **Step 1: Add Playwright scenarios**

Add tests that:

- enter guest mode from the landing page and reach `/dashboard`;
- refresh and remain in the same guest session;
- create guest sessions in two separate browser contexts and assert distinct `privateData.ownerId` values through the UI/API boundary;
- sign out, re-enter guest mode, and assert the owner changes;
- show that guest entry while registered does not replace the registered session.

Do not assert the 19-feed seed; PER-46 owns that behavior.

- [ ] **Step 2: Document lifecycle behavior**

Document that guest cookies are browser-session cookies, the server expires inactive anonymous identities after 24 hours, signing out or expiry starts a fresh guest identity, and sign-up uses Better Auth's linking flow. State explicitly that guest data is temporary and not a client-controlled ownership claim.

- [ ] **Step 3: Run the complete relevant verification**

Run: `pnpm lint && pnpm check-types && pnpm test:unit && pnpm test:integration && pnpm test:e2e`

Expected: all commands pass. If the integration environment is unavailable, report that separately rather than weakening the tests.

- [ ] **Step 4: Inspect the final diff**

Run: `git status --short && git diff --check && git diff --stat`

Expected: only the spec, plan, guest-session implementation/tests, server route/tests, guest CTA/tests, e2e coverage, and relevant README documentation are changed.
