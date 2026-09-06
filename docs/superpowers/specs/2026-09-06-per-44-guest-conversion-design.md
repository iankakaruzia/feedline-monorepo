# PER-44 — Guest browsing and conversion design

Status: Approved

## Authority and scope

This design implements [PER-44](https://linear.app/ikro-personal/issue/PER-44/deliver-guest-browsing-basic-search-layout-switching-and-gentle). Linear remains authoritative for product requirements. The existing guest identity, curated feed seed, read state, search, and focused-adaptive layout implementations remain in place.

PER-44 completes the guest evaluation journey by adding guest-aware presentation, a gentle conversion prompt, read-only guest feed management, account handoff, and guest-to-account data migration. It does not redesign search, layouts, ingestion, or the registered feed-management experience.

## Product decisions

- Guests may browse all, category, and feed views; search titles and descriptions; open articles; update read state; and use Standard, Compact, and Split layouts without a sign-up gate.
- The conversion prompt appears after meaningful engagement: the first article read or first layout change.
- The prompt is shown once per guest owner and browser session. Dismissing it suppresses later milestone prompts for that session.
- Guest feed management is read-only. Guests can inspect the 19 seeded subscriptions but cannot add, rename, organize, retry, or remove feeds.
- Creating an account or signing into an existing account migrates the guest's private data according to the approved PER-24 merge contract.
- The interface may promise that the current reading setup will transfer because migration is part of this change.

## Architecture

### Guest conversion state

A focused conversion-state module owns pure storage and trigger rules. A controller mounted by the authenticated application shell derives `isGuest` and the owner ID from the verified Better Auth session. It exposes stable engagement callbacks and renders the milestone prompt.

The controller stores dismissal under a versioned `sessionStorage` key containing the guest owner ID. This prevents one owner from inheriting another owner's dismissal after sign-out or guest rotation. If storage is unavailable or throws, an in-memory fallback preserves the current page experience. Storage failures never block navigation or product actions.

Milestone events are explicit. Article/read-state and layout interaction boundaries notify the controller; the controller does not infer engagement from route timing, scroll position, or broad query subscriptions. Repeated events are idempotent.

### Conversion prompt

The milestone prompt is a full-width inline callout directly below the application header. It participates in document layout and never covers content, sticky controls, or focused elements. It does not open a modal or take focus.

The callout uses the existing brand tokens and component primitives. Its heading is “Keep Your Reading Line.” Its copy explains that an account keeps read state and layout, enables custom feeds, and syncs across devices. It also states that the current setup will transfer. The primary action is “Create Account”; the secondary action is an icon-only dismiss control with an accessible name.

The prompt uses a polite live announcement when it first appears. Interactive targets are at least 44px, keyboard focus remains visible, and any entrance treatment animates opacity only and is disabled or reduced under `prefers-reduced-motion`.

### Guest-aware account and feed surfaces

The account menu labels anonymous sessions as “Guest” and provides a real Create Account link. Registered account behavior and sign-out remain unchanged.

The Feeds route separates shared subscription display from mutation controls. Guests receive:

- a clear explanation that the displayed feeds are the curated guest collection;
- a read-only list of subscriptions and health information;
- an inline Create Account invitation describing permanent custom feeds and sync;
- no mutation forms or destructive controls.

Registered users retain the existing add, retry, categorize, rename, remove, preference, and category-management controls. Guest browsing routes and layouts remain unaffected.

### Sign-up handoff

Conversion links target `/login` with the current internal route encoded through the existing validated `returnTo` mechanism. Clickable navigation uses TanStack Router links. Successful sign-up or sign-in returns to the validated route, refreshes auth-dependent state, and shows the registered experience.

## Guest-to-account migration

Better Auth 1.6 invokes the anonymous plugin's `onLinkAccount` callback when a signed-in anonymous user signs up or signs in with another method. The callback delegates to a dedicated database transfer service. The service owns no HTTP or UI behavior.

The transfer runs in one database transaction and follows this order:

1. Validate that source and target IDs differ and lock both user rows in a stable order.
2. Lock both owners' private rows.
3. Merge categories by normalized name. Existing target categories win on collision; guest-only categories move after the target's current positions. Build a complete guest-to-target category map.
4. Merge subscriptions by owner and feed. Existing target rows remain unless guest metadata is more specific: a non-null category, non-null custom title, or more specific refresh interval may replace the corresponding target value. Remap category IDs before writing.
5. Merge read state with logical OR. Preserve the latest non-null `read_at` and the latest update timestamp.
6. Union bookmarks, keeping one row per target owner and item.
7. Move reading activity only when the target does not already contain the same idempotency key. Remap historical category IDs through the category map.
8. Keep target preferences unless every persisted value is still the schema default. If so, replace them with the guest preference.
9. Update the target's server-maintained activity timestamp and commit.

After the callback succeeds, Better Auth completes account linking and removes the anonymous identity. Canonical feeds and items never move.

Any migration error is thrown back to Better Auth. The private-data transaction rolls back, conversion fails with the existing safe authentication error, and the anonymous session remains recoverable for retry. No partial owner remapping is allowed.

The same service handles a newly created account and an existing registered account. New targets naturally take all guest private data because they have no conflicting rows.

## Data and component boundaries

- The application shell owns prompt visibility but not account migration.
- Feed and article components emit engagement intent but do not read storage.
- The Feeds route branches presentation from verified session data; authorization remains server-derived.
- The database package owns merge semantics and transaction tests.
- The auth package only adapts Better Auth's callback arguments to the database service.

These boundaries keep conversion triggers independently testable and prevent route components from accumulating auth or merge logic.

## Error handling

- Prompt storage failure falls back to memory and is invisible to the user.
- Missing or stale guest session data suppresses guest-only UI rather than guessing identity.
- Failed feed queries use the existing actionable loading and error states.
- Invalid `returnTo` values fall back through the existing safe-path helper.
- Migration conflicts are resolved deterministically by the PER-24 rules.
- Migration or linking failure leaves guest data available and reports a non-sensitive retryable auth error.

## Performance

- Existing owner-scoped browse and search requests are unchanged.
- The conversion controller subscribes once to session identity and exposes stable callbacks.
- Prompt state is local and does not add server requests.
- Guest read-only rendering omits mutation hooks and management subtrees where practical.
- Account migration uses bounded owner-scoped queries, set-based inserts/updates, and a single transaction.

## Accessibility and responsive behavior

- The prompt is semantic, keyboard reachable, dismissible, and announced without moving focus.
- Links remain links and buttons remain actions.
- Icon-only controls have accessible names; decorative icons are hidden from assistive technology.
- Focus indicators, hover states, touch target size, text wrapping, and 200% zoom behavior follow the shared UI conventions.
- The prompt stacks without horizontal overflow on narrow viewports and remains inline on desktop.
- No guest capability relies on color, pointer hover, or animation.

## Verification

### Unit tests

- milestone prompt triggers after the first article read or layout change;
- repeated events do not reopen it;
- dismissal is scoped by guest owner and browser session;
- unavailable storage uses the in-memory fallback;
- registered users never receive guest prompts;
- guest feed rendering excludes every mutation control.

### Database and integration tests

- category transfer, normalized-name collision, and deterministic position allocation;
- duplicate subscription merge and category remapping;
- read-state OR and latest timestamp selection;
- bookmark union and reading-activity idempotency;
- default and non-default target preference behavior;
- new-account and existing-account linking;
- injected failure rolls back every private table and preserves the anonymous owner;
- successful linking removes the anonymous identity only after transfer.

### End-to-end flow

Run in a fresh browser context:

1. Enter from the landing page with Try as Guest.
2. Browse all, category, and feed views.
3. Search for matches in a title and description.
4. Switch layout and reload to prove guest-session persistence.
5. Open an article and verify read state.
6. Observe the milestone prompt, dismiss it, and verify it does not recur.
7. Open the guest Feeds surface and verify it is read-only.
8. Start account creation through the handoff.
9. Complete conversion and verify migrated layout, read state, and private feed data.

Registered feed management, search, layout, and authentication tests remain regression coverage.

Before completion, run lint, type checks, unit tests, integration tests, build, distribution guard, and targeted Playwright coverage. Review affected screens at mobile and desktop widths against the current Web Interface Guidelines.

## Non-goals

- Redesigning the landing page, search ranking, feed rows, article reader, or layout system.
- Adding server-persisted prompt analytics or dismissal state.
- Introducing a global client state library.
- Hiding Split layout from guests.
- Adding social providers or changing credential requirements.
