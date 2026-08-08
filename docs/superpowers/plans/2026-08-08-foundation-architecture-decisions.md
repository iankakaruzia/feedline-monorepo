# Foundation Architecture Decisions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish the approved application, identity, and ingestion architecture as authoritative Linear decision records, link them from the project index and repository, and close PER-18, PER-19, and PER-16 only after their acceptance criteria are verified.

**Architecture:** The approved design remains the implementation source for this plan. Linear receives three focused ADRs because it is the project's authoritative reference system; the repository receives only concise links and context. No runtime feature code is added in this plan because the three Linear issues are decision deliverables and their implementations belong to PER-17, PER-15, PER-24, PER-26, and PER-27.

**Tech Stack:** Linear documents and issues, Markdown, Git, pnpm

## Global Constraints

- Linear is the sole source of truth for Frontpage requirements and guidance.
- Preserve React 19, Vite, TanStack Router, Hono on Node.js, tRPC, Drizzle, PostgreSQL, and Better Auth.
- Production browser API traffic uses same-origin Vercel rewrites to the Render server.
- Canonical feeds and items are global; subscriptions and user state are private and owned by the verified Better Auth user ID.
- Guest identity uses Better Auth anonymous accounts, browser-session cookies, and a 24-hour server-side inactivity ceiling.
- Refresh dispatch uses signed QStash requests every five minutes and PostgreSQL leases.
- Render Free is a limited portfolio profile, not evidence that the under-three-second initial feed-load target is met.
- Do not create local `spec/`, `guidance/`, or duplicated authoritative architecture source trees.
- Do not modify the derived assets under `data/` or `starter/`.
- Do not commit `.superpowers/brainstorm/`.

---

## File and document map

| Artifact | Responsibility |
| --- | --- |
| Linear document `[ADR] Application Architecture and Runtime` | Authoritative PER-18 decision record |
| Linear document `[ADR] Persistence, Authentication, and Guest Sessions` | Authoritative PER-19 decision record |
| Linear document `[ADR] Feed Refresh, Caching, Observability, and Hosting` | Authoritative PER-16 decision record |
| Linear document `Project Reference Index` | Authoritative link index for all three ADRs |
| `README.md` | Local product summary and links to authoritative architecture decisions |
| `docs/superpowers/specs/2026-08-08-foundation-architecture-design.md` | Approved local design input; do not rewrite during execution |

The three ADR tasks are independently reviewable. Each task produces a Linear document URL consumed by Task 4.

---

### Task 1: Publish the application runtime ADR for PER-18

**Files:**
- Read: `docs/superpowers/specs/2026-08-08-foundation-architecture-design.md`
- Create in Linear: `[ADR] Application Architecture and Runtime`, parent issue `PER-18`
- Comment in Linear: `PER-18`

**Interfaces:**
- Consumes: approved design sections 2, 3, 4, and 12.3
- Produces: `runtimeAdrUrl: string`, the URL returned by Linear when the document is created

- [ ] **Step 1: Re-read PER-18 and confirm its acceptance criteria**

Use Linear `get_issue` with:

```json
{
  "id": "PER-18",
  "includeRelations": true
}
```

Expected: the issue requires a chosen approach, rejected alternatives, runtime boundaries, local and production topology, server-only feed fetching, and verification against server-dependent core features.

- [ ] **Step 2: Create the authoritative Linear document**

Use Linear `save_document` with `issue: "PER-18"`, title `[ADR] Application Architecture and Runtime`, and this exact structure and substance:

```markdown
# Application Architecture and Runtime

Status: Accepted
Date: 2026-08-08

## Context

Frontpage requires a fast React client, authenticated server APIs, PostgreSQL access, server-only feed fetching with a hard 10-second timeout, background refresh work, and public HTTPS deployment. The existing scaffold already uses React/Vite, TanStack Router, Hono/Node, tRPC, Drizzle, and Better Auth.

## Decision

- Deploy the React 19 and Vite SPA to Vercel.
- Deploy the Hono and Node.js API to Render.
- Route browser `/api/*` and `/trpc/*` requests through same-origin Vercel rewrites.
- Keep TanStack Router client-rendered.
- Keep Hono as the transport boundary and tRPC as the application API.
- Run signed QStash machine callbacks directly against dedicated Render endpoints.
- Restrict feed retrieval, redirects, parsing, database access, email credentials, and scheduler credentials to server-only packages.

## Boundaries

- `apps/web`: routes, presentation, browser state, and tRPC/auth clients
- `apps/server`: Hono transport, middleware, health, auth mount, and signed machine endpoints
- `packages/api`: authorization and application use cases
- `packages/auth`: Better Auth configuration and lifecycle hooks
- `packages/db`: Drizzle client, schemas, repositories, and migrations
- `packages/env`: validated environment contracts
- `packages/ui`: shared accessible UI and brand styles
- focused feed-ingestion package: URL policy, fetch contracts, retry, scheduling, and parser boundary
- focused email package: provider-neutral interface and provider adapters

The browser never imports server-only packages and cannot fetch arbitrary publisher URLs.

## Local topology

- Vite: `http://localhost:3001`
- Hono: `http://localhost:3000`
- PostgreSQL: Docker Compose
- Credentialed localhost CORS is explicit.
- Scheduler callbacks use authenticated local commands or a tunnel for end-to-end callback tests.

## Hosted topology

Browser → Vercel SPA and same-origin rewrites → Render Hono API → Neon PostgreSQL

QStash → signed Render dispatcher endpoint

Render → validated RSS/Atom publisher requests, Resend, and Sentry

## Alternatives rejected

### Consolidated Vercel serverless

Rejected because it changes the existing long-running Node entry point and introduces function-duration and connection constraints for feed ingestion.

### Cloudflare edge runtime

Rejected because Node/library compatibility and PostgreSQL connectivity add migration risk without improving the challenge outcome enough to justify it.

## Consequences

The selected split preserves the scaffold and allows worker-style Node processing. Production proxy behavior and cookie forwarding become explicit integration contracts. Render Free may sleep after inactivity and is therefore a limited portfolio profile; a performance-compliant release uses an always-on Render instance or demonstrates equivalent measured behavior.

## Verification

- Browser bundles contain no server secrets.
- Browser code cannot perform arbitrary publisher fetches.
- Vercel rewrites preserve Better Auth cookies.
- Direct Render machine endpoints reject unsigned requests.
- Runtime supports database access, a 10-second feed timeout, scheduled refresh, and HTTPS deployment.
- The compliant hosting profile meets linked performance targets before release.
```

Expected: Linear returns a document URL. Save it as `runtimeAdrUrl`.

- [ ] **Step 3: Read the created ADR back**

Use Linear `get_document` with the returned document ID or slug.

Expected:

- Parent is PER-18.
- Status is `Accepted`.
- All seven headings are present.
- The Render Free limitation is explicit.
- There is no placeholder marker or unresolved alternative.

- [ ] **Step 4: Add the verification comment to PER-18**

Use Linear `save_comment`:

```markdown
Architecture decision published: <runtimeAdrUrl>

Acceptance check:
- Chosen runtime and rejected alternatives are documented.
- Client, server, API, background-work, and shared-code boundaries are explicit.
- Local and production topologies are documented.
- Server-only feed fetching and the 10-second timeout boundary are preserved.
- Render Free is identified as a limited portfolio profile; the compliant profile remains explicit.

The issue should move to Done only after the Project Reference Index links this ADR.
```

Replace `<runtimeAdrUrl>` with the exact URL returned in Step 2.

---

### Task 2: Publish the persistence and identity ADR for PER-19

**Files:**
- Read: `docs/superpowers/specs/2026-08-08-foundation-architecture-design.md`
- Create in Linear: `[ADR] Persistence, Authentication, and Guest Sessions`, parent issue `PER-19`
- Comment in Linear: `PER-19`

**Interfaces:**
- Consumes: approved design sections 5, 6, 7, 11, and 12.1
- Produces: `identityAdrUrl: string`, the URL returned by Linear when the document is created

- [ ] **Step 1: Re-read PER-19 and confirm its acceptance criteria**

Use Linear `get_issue` for `PER-19` with relations included.

Expected: the issue requires compatible persistence and auth services, authenticated ownership, isolated expiring guests, migration/local/backup/environment strategy, password reset, cross-device persistence, and server-only secrets.

- [ ] **Step 2: Create the authoritative Linear document**

Use Linear `save_document` with `issue: "PER-19"`, title `[ADR] Persistence, Authentication, and Guest Sessions`, and this content:

```markdown
# Persistence, Authentication, and Guest Sessions

Status: Accepted
Date: 2026-08-08

## Decision

- Use Neon PostgreSQL as the hosted system of record and Drizzle for schemas, queries, and forward-only migrations.
- Keep Better Auth with its Drizzle adapter, email/password authentication, and database-backed registered sessions.
- Use Better Auth's anonymous plugin for guest identities.
- Send password-reset email through an application-owned transactional email interface backed initially by Resend.
- Store canonical feeds and items globally.
- Store subscriptions, categories, preferences, read state, bookmarks, and seeded guest state under the verified Better Auth user ID.

## Ownership

Every private server query derives the owner from the verified session. A user ID supplied by the client is never accepted as proof of ownership. Multiple subscribers reference one canonical feed and item set.

## Guest lifecycle

“Try as Guest” creates an anonymous Better Auth user and seeds private category/subscription rows referencing the 19 curated global feeds.

Registered sessions remain persistent. The guest-entry endpoint removes `Expires` and `Max-Age` from the anonymous Better Auth session cookie, making it a browser-session cookie. The database session stays time-bounded.

Unlinked anonymous users and all owned rows are purged after 24 hours of inactivity. Browser session restoration can preserve session cookies, so the server-side inactivity limit is authoritative.

## Account conversion

Better Auth's `onLinkAccount` hook transfers guest-owned rows to the registered user in one transaction, resolves duplicate subscriptions deterministically, commits, and then permits deletion of the anonymous identity. A failed transfer fails closed and leaves guest data recoverable.

## Environments and migrations

- Development: local Docker PostgreSQL
- Test: disposable database and fake external adapters
- Preview: isolated Neon branch/database and preview secrets
- Production: dedicated Neon database and production secrets

Migrations are generated, reviewed, and applied forward-only. Production does not use schema push.

## Backups and limits

Weekly encrypted logical backups are stored privately for 30 days and have documented restore instructions. Neon snapshots are supplementary. Upgrade before storage reaches 70% of Neon's 0.5 GB free allowance.

## Security

Production cookies are HTTP-only, secure, and same-site through the Vercel proxy. CSRF and origin checks remain enabled. Secrets remain server-only and are never accepted from browser configuration.

## Verification

- Guest A cannot access Guest B.
- User A cannot access User B.
- Guest cookies omit `Expires` and `Max-Age`; registered cookies remain persistent.
- Cleanup removes guests after 24 hours of inactivity.
- Sign-up transfers guest state; failed transfer preserves it.
- Password reset calls the email interface without exposing Resend credentials.
- Production bundles and logs contain no database, auth, email, or backup secrets.
```

Expected: save the returned URL as `identityAdrUrl`.

- [ ] **Step 3: Read the created ADR back**

Use Linear `get_document`.

Expected:

- Parent is PER-19.
- The global/private ownership split is explicit.
- The browser-session cookie transformation and 24-hour upper bound are explicit.
- Account conversion fails closed.
- Backup, environment, and migration strategies are explicit.

- [ ] **Step 4: Add the verification comment to PER-19**

Use Linear `save_comment` with:

```markdown
Architecture decision published: <identityAdrUrl>

Acceptance check:
- PostgreSQL, Drizzle, Better Auth, anonymous identity, and Resend adapter choices are documented.
- Registered ownership is enforced from the server session.
- Guest state is isolated and expires after 24 hours of inactivity.
- Password reset and persistent registered sessions are supported.
- Migrations, environments, backups, and server-only secrets are defined.

The issue should move to Done only after the Project Reference Index links this ADR.
```

Replace `<identityAdrUrl>` with the exact URL returned in Step 2.

---

### Task 3: Publish the ingestion operations ADR for PER-16

**Files:**
- Read: `docs/superpowers/specs/2026-08-08-foundation-architecture-design.md`
- Create in Linear: `[ADR] Feed Refresh, Caching, Observability, and Hosting`, parent issue `PER-16`
- Comment in Linear: `PER-16`

**Interfaces:**
- Consumes: approved design sections 8, 9, 10, 11, and 12.2
- Produces: `ingestionAdrUrl: string`, the URL returned by Linear when the document is created

- [ ] **Step 1: Re-read PER-16 and confirm its acceptance criteria**

Use Linear `get_issue` for `PER-16` with relations included.

Expected: the issue requires 15m/30m/1h/manual refresh, bounded backoff, conditional requests, operator visibility, and documented costs and limits.

- [ ] **Step 2: Create the authoritative Linear document**

Use Linear `save_document` with `issue: "PER-16"`, title `[ADR] Feed Refresh, Caching, Observability, and Hosting`, and this content:

```markdown
# Feed Refresh, Caching, Observability, and Hosting

Status: Accepted
Date: 2026-08-08

## Decision

- Use one signed QStash schedule every five minutes.
- Store due times, HTTP validators, freshness, retry state, and expiring leases in PostgreSQL.
- Process bounded batches with global and per-origin concurrency limits.
- Treat normalized persisted items as the durable content cache.
- Do not add Redis at this stage.

## Refresh demand

Subscription preferences are 15 minutes, 30 minutes, 1 hour, or manual only. For a shared canonical feed, the shortest active automatic preference determines demand. Manual refresh marks the feed due but uses the same lease and deduplication path.

One five-minute schedule consumes 288 messages per day before exceptional follow-ups, below QStash Free's 1,000-message allowance.

## Fetch behavior

- Hard 10-second timeout
- HTTP and HTTPS only
- SSRF validation before the initial request and every redirect
- Redirect and response-size limits
- Global and per-origin concurrency limits
- `If-None-Match` and `If-Modified-Since` when validators exist
- Relevant `Cache-Control`, `Retry-After`, ETag, and Last-Modified handling
- Canonical URL update only after a validated permanent redirect

A `304` updates freshness without parsing or item writes.

## Coordination and retries

The dispatcher claims due feeds using row locking and expiring leases. Only one active fetch may exist per canonical feed. Crashed work becomes eligible after lease expiry.

Timeouts, network failures, 429s, and 5xx responses use bounded exponential backoff with jitter. `Retry-After` is honored. 404 and 410 responses are marked likely permanent and retried less often. Backoff never exceeds 24 hours.

One feed failure does not block unrelated feeds and never deletes the last successful items.

## Observability

Each attempt records feed ID, correlation ID, timing, HTTP status, byte count, parsed/inserted/updated counts, outcome, sanitized error category, retry time, and next-fetch time.

Sentry captures server exceptions. QStash exposes delivery, retries, and dead letters. An authenticated health view aggregates slow, failing, stale, and rate-limited feeds.

Logs never contain response bodies, tokens, authorization headers, secrets, or unsanitized arbitrary URLs.

## Hosting and upgrade triggers

Initial profile: Vercel Hobby, Render Free, Neon Free, QStash Free.

Render Free can take about one minute to wake after inactivity and is not a performance-compliant profile by itself. Upgrade Render when cold starts or ingestion work threaten response targets. Upgrade Neon before 70% storage utilization. Upgrade QStash when message volume approaches its allowance or due work repeatedly spills into later windows.

## Verification scenarios

Walk through healthy responses, `304`, temporary/permanent redirects, forbidden redirect targets, timeout, 404, 410, 429 with `Retry-After`, 500, malformed XML, oversized responses, duplicate refresh requests, dispatcher crashes, and high-volume due batches using deterministic local fixtures.
```

Expected: save the returned URL as `ingestionAdrUrl`.

- [ ] **Step 3: Read the created ADR back**

Use Linear `get_document`.

Expected:

- Parent is PER-16.
- All four refresh preferences are named.
- Conditional requests, retries, leases, limits, logs, and alerts are explicit.
- QStash/Render/Neon limits and upgrade triggers are explicit.

- [ ] **Step 4: Add the verification comment to PER-16**

Use Linear `save_comment`:

```markdown
Architecture decision published: <ingestionAdrUrl>

Acceptance check:
- 15m, 30m, 1h, and manual-only preferences are supported.
- Conditional requests and shared-feed deduplication are defined.
- Failures use isolated, bounded backoff.
- Logs, attempt metrics, Sentry, QStash delivery visibility, and health aggregation are defined.
- Free-tier costs, limits, and upgrade triggers are explicit.

The issue should move to Done only after the Project Reference Index links this ADR.
```

Replace `<ingestionAdrUrl>` with the exact URL returned in Step 2.

---

### Task 4: Link the ADRs from Linear and the repository

**Files:**
- Modify in Linear: `Project Reference Index` (`project-reference-index-4fff4f9a0728`)
- Modify: `README.md:1-5`

**Interfaces:**
- Consumes: `runtimeAdrUrl`, `identityAdrUrl`, and `ingestionAdrUrl` from Tasks 1-3
- Produces: discoverable authoritative architecture links for contributors and downstream issues

- [ ] **Step 1: Update the Linear Project Reference Index**

Use `get_document` to read the latest index. Use `save_document` with an `insert_before` patch anchored on `## Guidance`.

Construct the inserted text using the exact URLs returned by Tasks 1-3:

```markdown
## Architecture decisions

* [[ADR] Application Architecture and Runtime](<runtimeAdrUrl>)
* [[ADR] Persistence, Authentication, and Guest Sessions](<identityAdrUrl>)
* [[ADR] Feed Refresh, Caching, Observability, and Hosting](<ingestionAdrUrl>)

```

Expected: the patch succeeds exactly once and preserves all existing specification, guidance, data, starter, and derived-asset sections.

- [ ] **Step 2: Read the index back and verify links**

Use Linear `get_document` for `project-reference-index-4fff4f9a0728`.

Expected: all three ADR titles and their returned URLs appear under `## Architecture decisions`.

- [ ] **Step 3: Write the failing repository-link check**

Run:

```bash
rg -n "PER-18|PER-19|PER-16|Project Reference Index" README.md
```

Expected: FAIL to find all four required references; the current README is Better-T-Stack boilerplate.

- [ ] **Step 4: Update the README introduction**

Replace the current title and opening paragraph with:

```markdown
# Frontpage

Frontpage is a customizable RSS and Atom reader for developers, designers, and tech professionals. The application uses a React/Vite client, a Hono/Node API, PostgreSQL, and Better Auth in a pnpm monorepo.

Linear is the source of truth for product requirements and architecture:

- [Project Reference Index](https://linear.app/ikro-personal/document/project-reference-index-4fff4f9a0728)
- [Application architecture and runtime](https://linear.app/ikro-personal/issue/PER-18/decide-application-architecture-and-runtime)
- [Persistence, authentication, and guest sessions](https://linear.app/ikro-personal/issue/PER-19/decide-database-authentication-and-guest-session-architecture)
- [Refresh, caching, observability, and hosting](https://linear.app/ikro-personal/issue/PER-16/decide-refresh-jobs-caching-observability-and-hosting-architecture)

The initial portfolio hosting profile uses Vercel Hobby and Render Free. Render Free's cold start is a documented limitation, not evidence that the production performance target is met.
```

Keep the existing `## Features` section and all following setup information.

- [ ] **Step 5: Run repository-link and whitespace checks**

Run:

```bash
rg -n "PER-18|PER-19|PER-16|Project Reference Index" README.md
git diff --check
```

Expected:

- `rg` reports the Project Reference Index and all three issue links.
- `git diff --check` exits 0 with no whitespace errors.

- [ ] **Step 6: Commit the local documentation change**

Run:

```bash
git add README.md
git commit -m "Document authoritative architecture decision links"
```

Expected: one commit containing the README update. The execution plan was committed before the isolated worktree was created. `.superpowers/` remains untracked and is not included.

---

### Task 5: Verify acceptance and update Linear issue state

**Files:**
- Read in Linear: `PER-18`, `PER-19`, `PER-16`, `PER-14`
- Read in Linear: all three ADRs and the Project Reference Index
- Update in Linear: `PER-18`, `PER-19`, `PER-16`, `PER-14`

**Interfaces:**
- Consumes: verified ADRs and index links from Tasks 1-4
- Produces: completed decision issues and a parent-workstream status note

- [ ] **Step 1: Run the repository verification commands**

Run:

```bash
pnpm check-types
pnpm build
git status --short --branch
```

Expected:

- Type checks pass for every package that currently exposes `check-types`.
- Both applications build successfully.
- The branch is ahead by the documentation commit.
- `.superpowers/` may remain untracked; no product source file is unexpectedly modified.

- [ ] **Step 2: Re-read every ADR and issue**

Use Linear `get_document` for each ADR and the Project Reference Index, then `get_issue` for PER-18, PER-19, and PER-16.

Expected:

- Each ADR is parented to the matching issue.
- The index links all three ADR URLs.
- Every acceptance criterion has a corresponding explicit ADR section.

If any expected item is absent, correct the authoritative Linear document and repeat this step before changing issue states.

- [ ] **Step 3: Resolve the correct completed state**

Use Linear `list_issue_statuses` for team `Personal`.

Expected: identify the team's completed state by `type: "completed"`; use its returned name or ID in the next step.

- [ ] **Step 4: Complete the three decision issues**

Use Linear `save_issue` for `PER-18`, `PER-19`, and `PER-16`, setting each to the completed state found in Step 3.

Expected: all three issues report `statusType: "completed"`.

- [ ] **Step 5: Add the parent workstream update**

Use Linear `save_comment` on PER-14:

```markdown
The interdependent foundation architecture decisions are complete:

- PER-18: application architecture and runtime
- PER-19: persistence, authentication, and guest sessions
- PER-16: refresh, caching, observability, and hosting

All three authoritative ADRs are linked from the Project Reference Index. The approved choices preserve the existing React/Vite + Hono/Node + tRPC + Drizzle + Better Auth scaffold.

Remaining Workstream 1 delivery:
- PER-17: scaffold and automated quality checks
- PER-15: design tokens, semantic foundations, environments, and secret handling

Render Free remains a limited portfolio profile; performance compliance requires the documented always-on upgrade or equivalent measured behavior.
```

Expected: PER-14 receives one top-level status comment. Do not mark PER-14 complete because PER-17 and PER-15 remain open.

- [ ] **Step 6: Record final evidence**

Run:

```bash
git log -1 --oneline
git status --short --branch
```

Expected:

- Latest commit is `Document authoritative architecture decision links`.
- No staged changes remain.
- `.superpowers/` is the only expected untracked path.

Report the three ADR URLs, the completed Linear issue links, the commit hash, and the passing verification commands.

