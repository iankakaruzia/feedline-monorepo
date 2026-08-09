# Design Tokens, Environments & Secrets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver PER-15 by mapping Brand Kit values into the live shadcn theme, establishing semantic/a11y foundations on the scaffold, documenting environment profiles and secret rotation, and closing Workstream 1.

**Architecture:** Brand Kit remains the value authority; `starter/tokens.css` stays a derived sync copy; `packages/ui/src/styles/globals.css` maps those values onto shadcn token names under `:root` / `.dark`. The web app uses system theme by default, skip-link + landmarks, and global focus/reduced-motion CSS. Environment docs and examples cover the current `packages/env` contract only. A short Linear document parented to PER-15 summarizes the operator contract.

**Tech Stack:** React 19, Vite, Tailwind v4, shadcn/ui, next-themes, `@fontsource-variable/inter`, `@t3-oss/env-core`, Zod, Linear docs

## Global Constraints

- Linear is the sole source of truth for Frontpage requirements and Brand Kit values.
- Do not import `starter/tailwind.css` as the live theme.
- Do not create local `spec/` or `guidance/` trees.
- Do not add QStash, Resend, or Sentry env vars yet.
- Do not implement PER-63 preference toggles.
- Preserve React 19, Vite, TanStack Router, Hono, tRPC, Drizzle, Better Auth.
- Secrets never enter client bundles, logs, or version control.
- `SKIP_ENV_VALIDATION` is build-only, never runtime.

---

## File and document map

| Artifact | Responsibility |
| --- | --- |
| `packages/ui/src/styles/globals.css` | Brand→shadcn mapping, product tokens, focus, reduced-motion, color-scheme |
| `apps/web/package.json` | Inter font dependency |
| `apps/web/src/index.css` or `main.tsx` | Import Inter font |
| `apps/web/src/components/theme-provider.tsx` / `__root.tsx` | `defaultTheme="system"` |
| `apps/web/src/components/header.tsx` | Semantic `<header>` |
| `apps/web/src/routes/__root.tsx` | Skip link + `<main id="main-content">` |
| `apps/web/src/components/mode-toggle.tsx` | Reduced-motion-safe toggle; clearer a11y naming |
| `apps/server/.env.example` | Server env placeholders |
| `apps/web/.env.example` | Web env placeholders |
| `README.md` | Token sync, env profiles, rotation, examples |
| Linear doc parented to PER-15 | Authoritative short env/secret contract summary |
| Project Reference Index | Link the new Linear doc |

---

### Task 1: Brand-mapped theme and global a11y CSS

**Files:**
- Modify: `packages/ui/src/styles/globals.css`
- Modify: `apps/web/package.json`
- Modify: `apps/web/src/main.tsx` (or `apps/web/src/index.css`)

**Interfaces:**
- Consumes: Brand Kit hex values from `starter/tokens.css` / Linear Design Tokens CSS
- Produces: shadcn CSS variables populated from Brand Kit; `@theme` product tokens; Inter loaded

- [ ] **Step 1: Install Inter**

```bash
pnpm --filter web add @fontsource-variable/inter
```

- [ ] **Step 2: Import the font in the web entry**

In `apps/web/src/main.tsx`, add before other imports:

```ts
import "@fontsource-variable/inter";
```

- [ ] **Step 3: Replace `globals.css` token blocks**

Set light `:root` and dark `.dark` shadcn variables from Brand Kit. Use these concrete mappings:

Light:

```css
:root {
  color-scheme: light;
  --background: #ffffff;
  --foreground: #1a1d21;
  --card: #ffffff;
  --card-foreground: #1a1d21;
  --popover: #ffffff;
  --popover-foreground: #1a1d21;
  --primary: #2563eb;
  --primary-foreground: #ffffff;
  --secondary: #f8f9fa;
  --secondary-foreground: #1a1d21;
  --muted: #f1f3f5;
  --muted-foreground: #57606a;
  --accent: #eff6ff;
  --accent-foreground: #1a1d21;
  --destructive: #dc2626;
  --border: #e1e4e8;
  --input: #e1e4e8;
  --ring: #2563eb;
  --chart-1: #2563eb;
  --chart-2: #1d4ed8;
  --chart-3: #16a34a;
  --chart-4: #ca8a04;
  --chart-5: #dc2626;
  --radius: 0.5rem;
  --sidebar: #f8f9fa;
  --sidebar-foreground: #1a1d21;
  --sidebar-primary: #2563eb;
  --sidebar-primary-foreground: #ffffff;
  --sidebar-accent: #f1f3f5;
  --sidebar-accent-foreground: #1a1d21;
  --sidebar-border: #e1e4e8;
  --sidebar-ring: #2563eb;
  --color-unread-indicator: #2563eb;
  --color-success: #16a34a;
  --color-warning: #ca8a04;
  --color-error: #dc2626;
  --color-border-subtle: #eceef0;
  --font-serif: "Georgia", "Charter", serif;
  --font-mono: "JetBrains Mono", "SF Mono", "Fira Code", monospace;
  --text-xs: 0.6875rem;
  --text-sm: 0.8125rem;
  --text-base: 1rem;
  --text-lg: 1.25rem;
  --text-xl: 1.5625rem;
  --text-2xl: 1.9375rem;
  --text-3xl: 2.4375rem;
  --leading-tight: 1.2;
  --leading-snug: 1.3;
  --leading-normal: 1.4;
  --leading-relaxed: 1.45;
  --leading-loose: 1.55;
  --space-1: 0.25rem;
  --space-2: 0.5rem;
  --space-3: 0.75rem;
  --space-4: 1rem;
  --space-5: 1.25rem;
  --space-6: 1.5rem;
  --space-8: 2rem;
  --space-10: 2.5rem;
  --space-12: 3rem;
  --space-16: 4rem;
  --space-20: 5rem;
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.05);
  --shadow-md: 0 4px 6px -1px rgba(0, 0, 0, 0.07), 0 2px 4px -2px rgba(0, 0, 0, 0.05);
  --shadow-lg: 0 10px 15px -3px rgba(0, 0, 0, 0.08), 0 4px 6px -4px rgba(0, 0, 0, 0.04);
  --sidebar-width: 16.25rem;
  --content-max-width: 45rem;
  --feed-max-width: 60rem;
  --page-max-width: 80rem;
}
```

Dark (Brand Kit dark palette; `color-scheme: dark`):

```css
.dark {
  color-scheme: dark;
  --background: #0d1117;
  --foreground: #e6edf3;
  --card: #161b22;
  --card-foreground: #e6edf3;
  --popover: #161b22;
  --popover-foreground: #e6edf3;
  --primary: #58a6ff;
  --primary-foreground: #0d1117;
  --secondary: #161b22;
  --secondary-foreground: #e6edf3;
  --muted: #21262d;
  --muted-foreground: #8b949e;
  --accent: #1a2332;
  --accent-foreground: #e6edf3;
  --destructive: #f85149;
  --border: #30363d;
  --input: #30363d;
  --ring: #58a6ff;
  --sidebar: #161b22;
  --sidebar-foreground: #e6edf3;
  --sidebar-primary: #58a6ff;
  --sidebar-primary-foreground: #0d1117;
  --sidebar-accent: #21262d;
  --sidebar-accent-foreground: #e6edf3;
  --sidebar-border: #30363d;
  --sidebar-ring: #58a6ff;
  --color-unread-indicator: #58a6ff;
  --color-success: #3fb950;
  --color-warning: #d29922;
  --color-error: #f85149;
  --color-border-subtle: #21262d;
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.3);
  --shadow-md: 0 4px 6px -1px rgba(0, 0, 0, 0.4), 0 2px 4px -2px rgba(0, 0, 0, 0.3);
  --shadow-lg: 0 10px 15px -3px rgba(0, 0, 0, 0.5), 0 4px 6px -4px rgba(0, 0, 0, 0.3);
}
```

Update `@theme inline`:

- `--font-sans: "Inter Variable", "Inter", system-ui, -apple-system, sans-serif;`
- `--font-serif` / `--font-mono` from custom properties
- Map `--color-unread-indicator`, success/warning/error, layout widths, type and spacing scales, shadows
- Keep existing shadcn color mappings; set radius scale from `--radius: 0.5rem` using Brand Kit steps where practical (`--radius-sm: 0.25rem`, etc.)

Update `@layer base`:

```css
@layer base {
  * {
    @apply border-border;
  }

  *:focus-visible {
    @apply outline-none ring-2 ring-ring ring-offset-2 ring-offset-background;
  }

  html {
    @apply font-sans;
  }

  body {
    @apply bg-background font-sans text-foreground;
  }

  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
  }
}
```

- [ ] **Step 4: Commit**

```bash
git add packages/ui/src/styles/globals.css apps/web/package.json apps/web/src/main.tsx pnpm-lock.yaml
git commit -m "$(cat <<'EOF'
Map Brand Kit tokens into the shared UI theme.

Establish Frontpage colors, type scales, focus-visible, and reduced-motion foundations while keeping shadcn component token names.
EOF
)"
```

---

### Task 2: System theme, landmarks, and scaffold a11y pass

**Files:**
- Modify: `apps/web/src/routes/__root.tsx`
- Modify: `apps/web/src/components/header.tsx`
- Modify: `apps/web/src/components/mode-toggle.tsx`
- Modify: `apps/web/index.html` (optional FOUC / color-scheme hint)

**Interfaces:**
- Consumes: ThemeProvider from next-themes; Brand-mapped CSS from Task 1
- Produces: Skip link target `#main-content`; semantic header/main; `defaultTheme="system"`

- [ ] **Step 1: Update root layout**

```tsx
<ThemeProvider
  attribute="class"
  defaultTheme="system"
  enableSystem
  disableTransitionOnChange
  storageKey="vite-ui-theme"
>
  <a
    href="#main-content"
    className="bg-background text-foreground focus:ring-ring sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:px-3 focus:py-2 focus:ring-2"
  >
    Skip to main content
  </a>
  <div className="grid h-svh grid-rows-[auto_1fr]">
    <Header />
    <main id="main-content" className="min-h-0 overflow-auto">
      <Outlet />
    </main>
  </div>
  <Toaster richColors />
</ThemeProvider>
```

- [ ] **Step 2: Semantic header**

Replace the outer `<div>` wrappers in `header.tsx` with `<header>` and keep `<nav>`:

```tsx
return (
  <header className="border-border border-b">
    <div className="flex flex-row items-center justify-between px-2 py-1">
      <nav className="flex gap-4 text-lg" aria-label="Primary">
        {/* links */}
      </nav>
      <div className="flex items-center gap-2">
        <ModeToggle />
        <UserMenu />
      </div>
    </div>
  </header>
);
```

- [ ] **Step 3: Mode toggle a11y / reduced motion**

Use `motion-safe:` for icon transitions (or omit transitions so global reduced-motion CSS wins). Set trigger label to `Theme` / `Change theme`. Optionally show current theme via `useTheme().theme` in `sr-only` text.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/routes/__root.tsx apps/web/src/components/header.tsx apps/web/src/components/mode-toggle.tsx apps/web/index.html
git commit -m "$(cat <<'EOF'
Default theme to system and add scaffold landmarks.

Add a skip link and semantic header/main so the baseline shell meets PER-15 accessibility foundations.
EOF
)"
```

---

### Task 3: Env examples, README, and Linear documentation

**Files:**
- Create: `apps/server/.env.example`
- Create: `apps/web/.env.example`
- Modify: `README.md`
- Create in Linear: document parented to PER-15
- Update: Project Reference Index

**Interfaces:**
- Consumes: `packages/env` server/web schemas
- Produces: example files; README operator docs; Linear doc URL linked from index

- [ ] **Step 1: Add env examples**

`apps/server/.env.example`:

```env
DATABASE_URL=postgresql://postgres:password@127.0.0.1:5432/feedline-monorepo
BETTER_AUTH_SECRET=replace-with-at-least-32-random-characters
BETTER_AUTH_URL=http://localhost:3000
CORS_ORIGIN=http://localhost:3001
NODE_ENV=development
```

`apps/web/.env.example`:

```env
VITE_SERVER_URL=http://localhost:3000
```

- [ ] **Step 2: Expand README**

Update Getting Started to prefer copying `.env.example` (fixtures remain valid for CI-like local isolation). Add sections:

1. **Design tokens** — Brand Kit authority; sync Linear → `starter/tokens.css` → `packages/ui` mapping; edit runtime theme in `globals.css`
2. **Environments** — development / test / preview / production table; required vars; `SKIP_ENV_VALIDATION` build-only; Vercel web sync vs Render server secrets
3. **Secret handling and rotation** — never `VITE_*` for secrets; rotate `BETTER_AUTH_SECRET` and DB credentials on leak/owner change; session invalidation after auth-secret rotation; update Render + Vercel + local together; future provider keys follow same rules

- [ ] **Step 3: Create Linear document on PER-15**

Title: `[Ops] Environments and Secret Handling`

Content summary: current required vars, four profiles, secret rules, rotation, links to README and Brand Kit / Accessibility. Parent issue: `PER-15`.

- [ ] **Step 4: Link from Project Reference Index**

Add the new document under an Environments / Operations (or adjacent) heading in `project-reference-index-4fff4f9a0728`.

- [ ] **Step 5: Commit repo docs**

```bash
git add apps/server/.env.example apps/web/.env.example README.md
git commit -m "$(cat <<'EOF'
Document environment profiles and secret rotation.

Add env examples and README guidance for the current packages/env contract without introducing future provider variables.
EOF
)"
```

---

### Task 4: Verify acceptance and close Linear issues

**Files:**
- None required unless verification finds fixes
- Linear: PER-15, PER-14

**Interfaces:**
- Consumes: Task 1–3 deliverables
- Produces: PER-15 and PER-14 marked Done

- [ ] **Step 1: Run quality gates**

```bash
pnpm check-types
pnpm build
pnpm lint
```

Expected: exit code 0.

- [ ] **Step 2: Secret bundle check**

```bash
rg -n "BETTER_AUTH_SECRET|DATABASE_URL|postgresql://" apps/web/dist || true
```

Expected: no matches containing real server secrets. Placeholder strings from docs must not appear as baked env values.

- [ ] **Step 3: Contrast sanity**

Confirm mapped pairs meet AA for normal text:

- Light: `#1a1d21` on `#ffffff`, `#57606a` on `#ffffff`, white on `#2563eb`
- Dark: `#e6edf3` on `#0d1117`, `#8b949e` on `#0d1117`, `#0d1117` on `#58a6ff`

- [ ] **Step 4: Mark PER-15 Done**

Update issue state to Done. Comment with summary of tokens, a11y foundations, env docs, Linear doc URL, and verification evidence.

- [ ] **Step 5: Close PER-14**

Comment that Workstream 1 is complete (PER-18/19/16/17/15). Mark PER-14 Done.

- [ ] **Step 6: Final commit if verification required code fixes**

Only if Steps 1–3 caused changes; otherwise no extra commit.
`)