# Frontpage Foundation Architecture Design

Status: Approved on 2026-08-08

Linear scope:

- [PER-14: Product and engineering foundation](https://linear.app/ikro-personal/issue/PER-14/workstream-1-product-and-engineering-foundation)
- [PER-18: Application architecture and runtime](https://linear.app/ikro-personal/issue/PER-18/decide-application-architecture-and-runtime)
- [PER-19: Database, authentication, and guest sessions](https://linear.app/ikro-personal/issue/PER-19/decide-database-authentication-and-guest-session-architecture)
- [PER-16: Refresh jobs, caching, observability, and hosting](https://linear.app/ikro-personal/issue/PER-16/decide-refresh-jobs-caching-observability-and-hosting-architecture)

Authoritative requirements remain in Linear. This document records the approved implementation decisions and does not replace those requirements.

## 1. Scope

This design selects the runtime, persistence, identity, guest-session, feed-refresh, cache, observability, and hosting foundations. It preserves the existing Better-T-Stack scaffold unless a requirement forces a change.

In scope:

- Runtime and package boundaries
- Local and hosted topology
- Database and data-ownership model
- Registered and anonymous identity lifecycle
- Feed refresh scheduling, conditional caching, retries, and leases
- Operational visibility, backups, service limits, and upgrade triggers
- Security boundaries and verification scenarios

Out of scope:

- The detailed feed-domain schema and indexes, owned by PER-24
- RSS/Atom parser implementation, owned by PER-26
- The secure fetch gateway implementation, owned by PER-27
- Product UI and visual design
- Quality-tool implementation, CI, and test-runner configuration, owned by PER-17
- Design-token and environment-documentation implementation, owned by PER-15

## 2. Decision summary

| Concern | Decision |
| --- | --- |
| Web runtime | React 19 and Vite SPA with TanStack Router on Vercel |
| API runtime | Hono on Node.js with tRPC on Render |
| Browser API path | Same-origin Vercel rewrites for `/api/*` and `/trpc/*` |
| Database | Neon PostgreSQL with Drizzle |
| Authentication | Better Auth with email/password and database sessions |
| Guest identity | Better Auth anonymous accounts with browser-session cookies |
| Email | Provider-neutral application adapter backed initially by Resend |
| Feed ownership | Canonical feeds and items shared globally |
| User ownership | Subscriptions, categories, preferences, read state, and bookmarks are private |
| Scheduling | Signed Upstash QStash invocation every five minutes |
| Job coordination | PostgreSQL due times, expiring leases, and bounded batches |
| Feed cache | HTTP validators and freshness metadata in PostgreSQL; normalized items are the content cache |
| Observability | Structured logs, compact fetch-attempt records, Sentry, and QStash delivery visibility |
| Initial hosting profile | Vercel Hobby, Render Free, Neon Free, QStash Free |
| Compliant hosting profile | Vercel plus an always-on Render instance when performance gates apply |

## 3. Alternatives considered

### 3.1 Consolidated Vercel serverless

This would place the static app and Hono API on Vercel and use QStash for background work.

Rejected because it changes the existing long-running Node entry point, introduces function-duration and connection constraints for ingestion, and gives less room for later worker-style processing. It remains a viable fallback if operating a separate Node service becomes undesirable.

### 3.2 Cloudflare edge runtime

This would deploy the app and Hono API at the edge with Cloudflare scheduling and queues.

Rejected because Node and library compatibility would need revalidation, PostgreSQL connectivity would require additional infrastructure, and the migration risk is not justified for this challenge.

### 3.3 Vercel web plus Render Node server

Selected because it preserves the scaffold, keeps server-only feed work in a conventional Node runtime, and provides a direct path from a free portfolio deployment to an always-on service.

Render Free sleeps after 15 minutes without inbound traffic and can take about one minute to wake. It therefore cannot guarantee the under-three-second initial feed-load target after idle periods. The free deployment is an explicitly limited portfolio profile. A performance-compliant public release must use an always-on Render instance or demonstrate equivalent performance under representative idle conditions.

## 4. Runtime topology

### 4.1 Production

```mermaid
flowchart TD
    Browser[Browser]
    Vercel[Vercel React SPA]
    Render[Render Hono Node API]
    Neon[Neon PostgreSQL]
    QStash[Upstash QStash]
    Resend[Resend]
    Sentry[Sentry]
    Publishers[RSS and Atom publishers]

    Browser -->|"HTTPS"| Vercel
    Vercel -->|"rewrite /api and /trpc"| Render
    QStash -->|"signed dispatcher request"| Render
    Render --> Neon
    Render --> Resend
    Render --> Sentry
    Render -->|"validated server-only fetch"| Publishers
```

Browser requests use the Vercel origin. Vercel reverse-proxies API and tRPC paths to Render, so production authentication does not depend on cross-site cookies. The Render origin exposes only health checks and signed machine endpoints directly; browser business traffic uses the Vercel origin.

The API remains a Node process using Hono, `@hono/node-server`, and tRPC. TanStack Router remains client-rendered. The landing page is a static, lightweight route; authenticated and guest dashboards load application data through tRPC.

### 4.2 Local development

- Vite runs on port 3001.
- Hono runs on port 3000.
- PostgreSQL runs through Docker Compose.
- Local browser requests use explicit CORS credentials between localhost ports.
- Secure-cookie behavior is environment-aware; production always requires HTTPS.
- QStash callbacks are represented by authenticated local test commands or a tunnel when end-to-end callback testing is required.

### 4.3 Package boundaries

- `apps/web`: routes, presentation, browser state, and tRPC/auth clients
- `apps/server`: Hono transport, middleware, health endpoints, auth mount, and signed machine endpoints
- `packages/api`: tRPC routers, authorization, and application use cases
- `packages/auth`: Better Auth configuration and identity lifecycle hooks
- `packages/db`: Drizzle client, schemas, repositories, and migrations
- `packages/env`: environment contracts and validation
- `packages/ui`: shared accessible UI primitives and brand-aligned styles
- A focused feed-ingestion package: URL policy, fetch contracts, scheduling policy, retry policy, and parser boundary
- A focused email package: provider-neutral transactional email interface with a Resend implementation

The browser never imports server-only packages. Feed retrieval, redirect handling, parsing, database access, email credentials, and scheduler credentials remain server-only.

## 5. Persistence and ownership

PostgreSQL is the system of record.

Canonical feed sources and normalized items are global records. Multiple users subscribing to the same normalized feed URL reference one canonical feed and one item set. This prevents duplicate publisher requests and duplicate content storage.

Private records are keyed to the Better Auth user ID:

- Feed subscriptions
- Categories and category ordering
- Preferences, including refresh interval and layout
- Read/unread state
- Bookmarks
- Guest-specific seeded state

Every private query obtains the owner from the verified server session. A client-supplied user ID is never accepted as an authorization boundary.

PER-24 will define exact tables, indexes, deduplication keys, cascade behavior, and retention. It must preserve these boundaries and include bounded content retention suitable for Neon Free's storage limit.

## 6. Registered identity and email

Better Auth remains the identity service with the Drizzle adapter.

Required registered-user behavior:

- Email/password sign-up
- Sign-in and sign-out
- Rolling persistent sessions across browser restarts
- Password reset
- Server-side route and procedure protection
- Cross-device persistence through PostgreSQL

Application code depends on a transactional email interface rather than Resend directly. The first implementation sends password-reset mail through Resend. Templates receive validated application data, while provider credentials remain inside the server adapter.

Production cookies are HTTP-only, secure, and same-site because browser auth traffic uses the Vercel proxy. CSRF and origin checks remain enabled. Trusted origins are explicit per environment.

## 7. Anonymous guest lifecycle

### 7.1 Entry

“Try as Guest” calls a dedicated server endpoint that uses Better Auth's anonymous plugin to create an anonymous user and session.

Better Auth applies one session policy by default. Frontpage needs persistent registered sessions but browser-session guest cookies. The guest-entry endpoint therefore forwards the Better Auth session cookie after removing its `Expires` and `Max-Age` attributes. The underlying database session remains time-bounded. An integration test treats this cookie transformation as a security-sensitive contract.

The guest receives private category and subscription rows referencing the 19 global curated feeds. This allows guest read state, layout choices, and other exploration to remain isolated.

### 7.2 Isolation and expiry

- Guest A cannot read or mutate Guest B's records.
- The browser-session cookie disappears when the browser session ends.
- Anonymous users not linked to a registered account are purged after 24 hours of inactivity.
- Cleanup removes all guest-owned records transactionally and is safe to rerun.
- No guest identifier is accepted from request input as proof of ownership.

Browser session restoration can preserve session cookies in some browsers. The 24-hour server-side inactivity limit is the authoritative upper bound.

### 7.3 Account conversion

When a guest signs up, Better Auth's `onLinkAccount` hook transfers guest-owned records to the new registered user in one transaction.

The transfer:

1. Locks the anonymous ownership records.
2. Reassigns categories, subscriptions, preferences, read state, and bookmarks.
3. Resolves unique conflicts deterministically, favoring explicit guest changes over seeded defaults.
4. Commits before the anonymous identity is deleted.

If transfer fails, account linking fails closed and leaves the guest data recoverable for retry. Canonical feeds and items do not move because they are global.

## 8. Feed refresh and conditional caching

### 8.1 Scheduling

One QStash schedule sends a signed request every five minutes. The dispatcher calculates due work from each canonical feed's `nextFetchAt`.

Subscription preferences support:

- 15 minutes
- 30 minutes
- 1 hour
- Manual only

For a shared feed, the shortest active subscriber interval determines automatic demand. Manual-only subscriptions create no automatic demand. A manual refresh marks the canonical feed due but still uses the same lease and deduplication path.

The five-minute schedule uses 288 messages per day before exceptional follow-up work, below QStash Free's 1,000-message daily allowance.

### 8.2 Coordination

The dispatcher:

1. Selects due feeds.
2. Claims them with PostgreSQL row locking and an expiring lease.
3. Processes a bounded batch with global and per-origin concurrency limits.
4. Records the outcome and computes the next due time.
5. Releases or expires the lease safely.

Only one active fetch may exist for a canonical feed. A crashed worker cannot hold a permanent lock because leases expire. Due work beyond a dispatcher window remains queued by `nextFetchAt` and is picked up by a later invocation.

### 8.3 HTTP behavior

The fetch gateway must:

- Allow only HTTP and HTTPS
- Reject credentials in URLs
- Resolve and reject private, loopback, link-local, metadata, and other forbidden addresses before every request and redirect
- Apply a hard 10-second timeout
- Limit redirect depth and response size
- Apply global and per-origin concurrency limits
- Send `If-None-Match` and `If-Modified-Since` when available
- Honor relevant `Cache-Control`, `Retry-After`, ETag, and Last-Modified semantics
- Update a canonical URL after a validated permanent redirect

A `304 Not Modified` response updates freshness without parsing or rewriting items. Normalized persisted items are the durable content cache; no Redis or secondary cache is introduced at this stage.

## 9. Failure handling

Feed failures are isolated by canonical feed.

| Failure | Behavior |
| --- | --- |
| Timeout or network error | Bounded exponential backoff with jitter |
| 429 | Honor `Retry-After`, then bounded backoff |
| 5xx | Bounded exponential backoff with jitter |
| 404 or 410 | Mark likely permanent and retry at a reduced frequency |
| Invalid redirect target | Reject, retain the last safe canonical URL, and record a security-safe error |
| Malformed feed | Preserve the previous successful items and record a parse failure |
| Oversized response | Abort before parsing and record a size-limit failure |
| `304 Not Modified` | Refresh metadata without item writes |
| Dispatcher crash | Lease expires and later work retries |

Backoff never exceeds 24 hours. One slow or broken feed cannot block unrelated feeds or the browser UI. The last successful fetch time remains visible after a failure.

## 10. Observability

Each fetch emits a structured event and a compact fetch-attempt record containing:

- Correlation and feed IDs
- Start time and duration
- HTTP status
- Response bytes
- Parsed, inserted, and updated item counts
- Outcome and sanitized error category
- Retry and next-fetch timing

Logs must not contain feed response bodies, session tokens, authorization headers, secrets, or unsanitized arbitrary URLs.

Operational signals:

- Sentry captures server exceptions and alerts.
- QStash exposes callback delivery, retries, and dead-letter failures.
- An authenticated ingestion-health view aggregates slow, failing, stale, and rate-limited feeds from fetch-attempt records.
- The Render health endpoint verifies process readiness without exposing secrets or detailed internals.

## 11. Environments, backups, and limits

Environment profiles:

- Development: local apps and Docker PostgreSQL
- Test: disposable database, local fixtures, fake email adapter, and mocked publisher servers
- Preview: isolated Neon branch/database and preview-specific secrets
- Production: dedicated Neon database and production-only credentials

Migrations are generated, reviewed, and applied forward-only. Production deploys do not use schema push.

Weekly encrypted logical backups are uploaded to private object storage and retained for 30 days. Restore instructions are documented and exercised before declaring the backup path operational. Neon snapshots are supplementary, not the only backup.

Free-tier limits are operational constraints, not silent requirement changes:

- Upgrade Neon before production storage reaches 70% of its 0.5 GB free allowance.
- Upgrade QStash when sustained message volume approaches the daily allowance or dispatcher work repeatedly spills into later windows.
- Upgrade Render when cold starts, sustained traffic, or ingestion work threatens response-time or reliability targets.
- Keep the architecture provider-portable through PostgreSQL, HTTP callbacks, and application-owned adapters.

## 12. Verification

### 12.1 Identity and ownership

- Anonymous guest creation sets a session cookie without `Expires` or `Max-Age`.
- Registered sessions remain persistent.
- Guest A cannot access Guest B.
- Authenticated User A cannot access User B.
- Closing the browser context loses guest access.
- Cleanup removes inactive anonymous records and owned data after 24 hours.
- Sign-up transfers guest state and removes the anonymous identity.
- A failed transfer leaves guest state intact.
- Password reset uses the email adapter without exposing provider credentials.

### 12.2 Feed scenarios

Use deterministic local HTTP fixtures for:

- Healthy RSS and Atom responses
- `304 Not Modified`
- Temporary and permanent redirects
- Redirect to a forbidden address
- Timeout
- 404 and 410
- 429 with `Retry-After`
- 500
- Malformed XML
- Oversized response
- Duplicate concurrent refresh requests
- High-volume due-feed batches

Tests verify timeouts, validators, leases, backoff, concurrency, item preservation, and log redaction without accessing live publishers.

### 12.3 Production boundaries

- Browser bundles contain no database, QStash, Resend, auth, or backup secrets.
- Browser code cannot perform arbitrary publisher fetches.
- Unsigned scheduler requests are rejected.
- Vercel rewrites preserve Better Auth cookie behavior.
- Direct Render business endpoints enforce expected origin and authentication policy.
- The free hosting profile's cold-start behavior is measured and documented.
- The compliant hosting profile meets the linked performance targets before release.

## 13. Follow-on sequence

1. Use this design to complete decision records for PER-18, PER-19, and PER-16.
2. Design and implement PER-17 so CI verifies these boundaries with isolated databases and publisher fixtures.
3. Design and implement PER-15 for brand tokens, accessible global behavior, environment examples, and secret rotation.
4. Continue with PER-24, PER-26, and PER-27 without changing the ownership or runtime boundaries recorded here.

