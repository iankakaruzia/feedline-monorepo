# Isolated Session-Scoped Guest State

Status: Approved
Date: 2026-09-02
Issue: [PER-43](https://linear.app/ikro-personal/issue/PER-43/create-isolated-session-scoped-guest-state)

## Scope

PER-43 establishes the guest identity and session boundary. Seeding the curated feeds and categories remains owned by PER-46.

## Architecture

Add a server-owned `POST /api/guest` entry point. The endpoint reads the request's verified Better Auth session and makes the following decisions:

1. An existing anonymous session is returned unchanged, making repeated guest entry idempotent for the current browser session.
2. An existing registered session receives a conflict response without creating or changing identity.
3. No session invokes Better Auth's anonymous sign-in operation.

The endpoint forwards the Better Auth response while rewriting only the guest session cookie's `Expires` and `Max-Age` attributes away. The database session remains bounded by the existing inactivity lifecycle. Ownership continues to be derived from the verified session in the tRPC context; no guest ID is accepted from the browser.

## State And Recovery

The landing page's guest CTA calls `/api/guest` with credentials included and navigates to `/dashboard` on success. Existing guest and registered application data use the same protected procedures, with `isGuest` available for presentation and future guest prompts.

When a guest signs out or the server-side inactivity limit expires the session is invalid. The protected route redirects to login as it does for any missing session. A later guest entry creates a new anonymous identity, so stale guest state cannot reappear through client state or a reused identifier.

Guest signup remains Better Auth's anonymous account-linking flow. State transfer is not implemented as part of this change, and feed/category seeding is not duplicated here.

## Error Handling

The endpoint returns a generic failure response for anonymous-session creation failures and does not expose identity or credential details. The client disables the CTA during the request, displays an actionable error, and does not navigate until the server confirms the session.

## Testing

- Unit-test guest-entry decision logic and removal of persistent cookie attributes while preserving other cookie attributes.
- Integration-test guest creation, idempotent resume, registered-session rejection, browser-session cookie output, owner isolation, sign-out/re-entry, and expired-session recovery.
- Playwright-test separate browser contexts, refresh, sign-out, and guest re-entry. Avoid asserting seeded feed counts because that belongs to PER-46.
