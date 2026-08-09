# Frontpage Design Tokens, Environments & Secrets Design

Status: Approved on 2026-08-08

Linear scope:

- [PER-14: Product and engineering foundation](https://linear.app/ikro-personal/issue/PER-14/workstream-1-product-and-engineering-foundation)
- [PER-15: Design tokens, semantic foundations, environments, and secret handling](https://linear.app/ikro-personal/issue/PER-15/establish-design-tokens-semantic-foundations-environments-and-secret)

Authoritative requirements remain in Linear ([Brand Kit](https://linear.app/ikro-personal/document/guidance-brand-kit-700a2da53b8b), [Design Tokens CSS](https://linear.app/ikro-personal/document/starter-design-tokens-css-58ef32b5b395), [Accessibility Guidance](https://linear.app/ikro-personal/document/guidance-accessibility-c11dc48dff34)). This document records the approved implementation decisions and does not replace those requirements.

## 1. Scope

This design establishes a brand-aligned UI foundation and safe environment conventions for Frontpage. It is the final Workstream 1 delivery after architecture ADRs (PER-18, PER-19, PER-16) and the quality scaffold (PER-17).

In scope:

- Mapping Brand Kit token values into the live shadcn theme in `packages/ui`
- System-default light/dark theming with class-based `.dark`
- Global focus-visible, reduced-motion, and semantic shell foundations
- Scaffold-only accessibility pass on already-shipped screens
- Development, test, preview, and production environment documentation
- Required-variable catalog, examples, and secret-rotation expectations for the current `packages/env` contract

Out of scope:

- Importing `starter/tailwind.css` as the live application theme
- Future provider environment variables (QStash, Resend, Sentry, backups)
- Landing-page redesign and feed UI (later product issues)
- User-toggleable high-contrast, reduced-motion, and dyslexia-friendly preferences (PER-63)
- Full Accessibility Guidance checklist items that belong to feed/reader features

## 2. Decision summary

| Concern | Decision |
| --- | --- |
| Token integration | Map Brand Kit values into shadcn runtime tokens; keep component token names |
| Dark mode default | `system` via `next-themes` |
| Dark mode mechanism | Class `.dark` (not starter `prefers-color-scheme` as the app driver) |
| A11y depth | Global foundations plus scaffold pass |
| Env schema | Document and example the current contract only |
| Docs authority | README for operators; short Linear document parented to PER-15; no local `spec/` tree |

## 3. Token architecture

### 3.1 Authority and sync

- Linear Brand Kit and Design Tokens CSS are the source of truth for values.
- Local `starter/tokens.css` remains a derived sync copy per `REFERENCE.md`. It is not imported by `apps/web` or `packages/ui`.
- Sync rule when Brand Kit changes: update Linear first, refresh `starter/tokens.css`, then remirror values into the shadcn mapping in `packages/ui/src/styles/globals.css`. Document this path in `README.md`.

### 3.2 Runtime mapping

`packages/ui/src/styles/globals.css` remains the only CSS entry used by `apps/web`. Replace default shadcn oklch neutrals with Brand Kit hex values:

| shadcn token | Brand Kit source |
| --- | --- |
| `--background` | `--color-bg-primary` |
| `--foreground` | `--color-text-primary` |
| `--card` / `--popover` | `--color-surface` |
| `--card-foreground` / `--popover-foreground` | `--color-text-primary` |
| `--primary` | `--color-accent` |
| `--primary-foreground` | Light/dark text that meets WCAG AA on accent |
| `--secondary` / `--muted` | `--color-bg-secondary` / `--color-bg-tertiary` as needed for AA |
| `--secondary-foreground` | `--color-text-primary` |
| `--muted-foreground` | `--color-text-secondary` or tertiary chosen for AA on muted surfaces |
| `--accent` (shadcn hover surface) | `--color-accent-subtle` or `--color-bg-tertiary` (not brand accent blue) |
| `--accent-foreground` | `--color-text-primary` |
| `--destructive` | `--color-error` |
| `--border` / `--input` | `--color-border` |
| `--ring` | Accent-derived focus ring |
| `--sidebar*` | Secondary background with matching text and border |
| `--radius` | Brand `--radius-md` (`0.5rem`) as base; keep relative sm/lg scale |

Also expose product tokens in `@theme` for later screens:

- `--color-unread-indicator`
- Layout widths (`sidebar`, `content`, `feed`, `page` max widths)
- Type scale, line heights, font weights, spacing, radius, and shadow scales from Brand Kit

Light values live on `:root`. Dark values live under `.dark` using the Brand Kit dark palette.

### 3.3 Typography loading

- Sans: Inter, loaded for the app (not declared-only).
- Serif: Georgia system stack until reader view ships.
- Mono: JetBrains Mono or system mono stack available via theme tokens.

### 3.4 Theme behavior

- `ThemeProvider` uses `defaultTheme="system"` so OS preference applies until the user overrides via the existing mode toggle.
- Optional cheap FOUC guard in `index.html` is allowed if it does not add complexity beyond a small inline script or `color-scheme` CSS.
- Starter’s `@media (prefers-color-scheme: dark)` block remains on the derived file only; the running app does not rely on it.

## 4. Semantic and accessibility foundations

### 4.1 Global CSS (`packages/ui` base layer)

- Visible `:focus-visible` ring using `--ring` / brand accent.
- `@media (prefers-reduced-motion: reduce)` short-circuits non-essential transitions and animations, including skeleton pulse and decorative theme-toggle motion.
- `color-scheme: light` on `:root` and `color-scheme: dark` on `.dark`.

### 4.2 App shell (`apps/web`)

- Skip link targeting `#main-content`.
- Landmarks: `<header>` for existing navigation, `<main id="main-content">` wrapping the route outlet.
- Mode toggle keeps light/dark/system choices with clear accessible naming for the current theme.

### 4.3 Scaffold pass

- Fix obvious landmark, contrast, and focus gaps on already-shipped scaffold screens only.
- Do not redesign the landing page or build feed UI in this issue.

## 5. Environments and secrets

### 5.1 Profiles

Aligned with foundation architecture ADR §11:

| Profile | Handling |
| --- | --- |
| Development | Local apps and Docker PostgreSQL; copy fixtures into `apps/*/.env`; replace before shared use |
| Test | CI and Playwright inject fixtures; disposable database; `NODE_ENV=test` |
| Preview | Isolated Neon branch and preview secrets; web via `pnpm env:preview`; API secrets on Render (documented, not automated here) |
| Production | Dedicated Neon and production credentials; `pnpm env:production` for web; Render for server |

### 5.2 Current contract

Document and provide examples for the existing `@feedline-monorepo/env` surface only:

- Server: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `CORS_ORIGIN`, `NODE_ENV`
- Web: `VITE_SERVER_URL`

Add committed `apps/server/.env.example` and `apps/web/.env.example` with safe placeholders (not production secrets). Fixtures under `tests/fixtures/` remain local/CI isolation values.

Zod validation via `@t3-oss/env` remains the hard gate. `SKIP_ENV_VALIDATION` is build-only (Docker image build) and must not be used for runtime deploys or local `pnpm dev`.

### 5.3 Secret handling rules

- Server secrets are consumed only through `@feedline-monorepo/env/server`.
- Never expose secrets via `VITE_*` client variables.
- `.env` files stay gitignored; only examples and non-production fixtures are committed.
- Do not put secrets in logs, client bundles, or documentation as live values.
- Rotation expectations (documented in README):
  - Rotate `BETTER_AUTH_SECRET` and database credentials on suspected leak or ownership change.
  - Expect session invalidation after auth-secret rotation.
  - Update Render, Vercel, and local copies in the same change window.
  - QStash, Resend, and Sentry follow the same rules when those keys are added later.

### 5.4 Documentation homes

- Operator detail lives in `README.md` (setup, profiles, required variables, rotation).
- A short Linear document parented to PER-15 summarizes the contract and links Brand Kit, Accessibility Guidance, and the README.
- Do not create a local `spec/` or `guidance/` tree.

## 6. Verification

### 6.1 Environment failures

- Missing or invalid required variables fail at process start with clear field-level Zod errors.
- Invalid `VITE_SERVER_URL` fails web env validation at build or dev start.

### 6.2 Secret leakage

- Grep production web build output for server-only strings such as `DATABASE_URL` and `BETTER_AUTH_SECRET`.
- Confirm `.env` remains gitignored and only examples/fixtures are committed.

### 6.3 UI and accessibility

- Spot-check Brand-mapped contrast pairs (primary text on background, secondary text on surfaces, accent buttons) against WCAG AA; adjust mapping if any pair fails.
- Manual: keyboard tab through scaffold, visible focus, skip link reaches `#main-content`.
- Manual: OS light/dark with `system` default; `prefers-reduced-motion: reduce` disables decorative motion.
- Keep existing CI from PER-17 green. No new contrast CI tool is required for this issue.

### 6.4 Acceptance mapping

| Criterion | Proof |
| --- | --- |
| Brand-kit tokens are the source of truth | Mapping and sync rule in README; runtime values match Brand Kit |
| Base text and interactive states meet WCAG AA | Contrast spot-check on mapped pairs |
| Dark mode and reduced motion follow user preferences | `system` default plus CSS `prefers-reduced-motion` |
| Secrets never enter client bundles, logs, or version control | Bundle grep, gitignore, documentation |
| Environment validation fails clearly when required configuration is missing | Existing Zod errors documented; examples list required keys |

### 6.5 Workstream closeout

When PER-15 acceptance is met: mark PER-15 Done, update PER-14, and complete Workstream 1 if no other children remain open.

## 7. Non-goals and deferred work

- High-contrast, user reduced-motion toggle, and dyslexia-friendly preferences → PER-63
- Feed-specific accessibility (live regions, unread announcements, sanitized content) → feed feature issues
- Always-on Render upgrade and performance measurement → hosting follow-through from PER-16 ADR
- Expanding `packages/env` for QStash, Resend, Sentry → when those features land
)