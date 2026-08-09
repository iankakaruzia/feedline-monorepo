# Frontpage

Frontpage is a customizable RSS and Atom reader for developers, designers, and tech professionals. The application uses a React/Vite client, a Hono/Node API, PostgreSQL, and Better Auth in a pnpm monorepo.

Linear is the source of truth for product requirements and architecture:

- [Project Reference Index](https://linear.app/ikro-personal/document/project-reference-index-4fff4f9a0728)
- [Application architecture and runtime](https://linear.app/ikro-personal/issue/PER-18/decide-application-architecture-and-runtime)
- [Persistence, authentication, and guest sessions](https://linear.app/ikro-personal/issue/PER-19/decide-database-authentication-and-guest-session-architecture)
- [Refresh, caching, observability, and hosting](https://linear.app/ikro-personal/issue/PER-16/decide-refresh-jobs-caching-observability-and-hosting-architecture)

The initial portfolio hosting profile uses Vercel Hobby and Render Free. Render Free's cold start is a documented limitation, not evidence that the production performance target is met.

## Features

- **TypeScript** - For type safety and improved developer experience
- **TanStack Router** - File-based routing with full type safety
- **TailwindCSS** - Utility-first CSS for rapid UI development
- **Shared UI package** - shadcn/ui primitives live in `packages/ui`
- **Hono** - Lightweight, performant server framework
- **tRPC** - End-to-end type-safe APIs
- **Node.js** - Runtime environment
- **Drizzle** - TypeScript-first ORM
- **PostgreSQL** - Database engine
- **Authentication** - Better-Auth
- **Biome** - Linting and formatting
- **PWA** - Progressive Web App support

## Getting Started

From a clean clone:

```bash
pnpm install
pnpm db:start
cp tests/fixtures/ci-server.env apps/server/.env
cp tests/fixtures/ci-web.env apps/web/.env
pnpm db:push
pnpm dev
```

Open [http://localhost:3001](http://localhost:3001) for the web app and [http://localhost:3000](http://localhost:3000) for the API.

Replace the copied fixture values before any shared or production use. Fixture secrets are for local and CI isolation only.

## Database Setup

PostgreSQL is provided by Docker Compose (`pnpm db:start`). Apply the schema with:

```bash
pnpm db:push
```

## Quality checks

CI-equivalent commands (requires Postgres for integration and e2e):

```bash
pnpm lint
pnpm check-types
pnpm test:unit
pnpm build
pnpm dist:guard
pnpm test:integration
pnpm exec playwright install --with-deps chromium
pnpm test:e2e
```

Or run the aggregate script (same gates; Playwright needs OS browser deps locally):

```bash
pnpm ci
```

GitHub Actions installs Chromium with system dependencies and runs the same gates on pull requests and `main`. Enable branch protection on the `CI` workflow jobs so failures block integration.

| Script | Purpose |
| --- | --- |
| `pnpm lint` | Non-mutating Biome check (CI-safe) |
| `pnpm check` / `pnpm lint:fix` | Biome with autofix |
| `pnpm test:unit` | Vitest unit smoke |
| `pnpm test:integration` | API smoke against disposable Postgres |
| `pnpm test:e2e` | Playwright landing-page smoke |
| `pnpm dist:guard` | Fail if `apps/web/dist` contains challenge reference material |

## UI Customization

React web apps in this stack share shadcn/ui primitives through `packages/ui`.

- Change design tokens and global styles in `packages/ui/src/styles/globals.css`
- Update shared primitives in `packages/ui/src/components/*`
- Adjust shadcn aliases or style config in `packages/ui/components.json` and `apps/web/components.json`

### Add more shared components

Run this from the project root to add more primitives to the shared UI package:

```bash
npx shadcn@latest add accordion dialog popover sheet table -c packages/ui
```

Import shared components like this:

```tsx
import { Button } from "@feedline-monorepo/ui/components/button";
```

### Add app-specific blocks

If you want to add app-specific blocks instead of shared primitives, run the shadcn CLI from `apps/web`.

## Deployment

### Docker Compose

- Target: server
- Config: `docker-compose.yml` (app Dockerfiles live in `apps/*/Dockerfile`)
- Build images: pnpm run docker:build
- Start: pnpm run docker:up
- Logs: pnpm run docker:logs
- Stop: pnpm run docker:down

Environment variables are read from each app's `.env` file (baked into web builds for public variables) and overridden in `docker-compose.yml` for container networking.

For more details, see the guide on [Deploying with Docker Compose](https://www.better-t-stack.dev/docs/guides/docker).

### Vercel Services

- Target: web
- Config: `vercel.json`
- Link the project first: pnpm run deploy:setup
- Local Vercel dev: pnpm run dev:vercel
- Sync preview env: pnpm run env:preview
- Sync production env: pnpm run env:production
- Dry-run check (no upload): pnpm run deploy:check
- Preview deploy: pnpm run deploy
- Production deploy: pnpm run deploy:prod
  Vercel Services share project environment variables, but deploys do not upload local `.env` files automatically. Link the project with `vercel link`, then run the env sync command before your first deploy (otherwise the deployment starts with no env vars), or pass one-off envs with `vercel deploy -e KEY=value`.
  Pass Vercel CLI flags to the env sync command directly, for example: `pnpm run env:production --scope your-team`.

For more details, see the guide on [Deploying to Vercel](https://www.better-t-stack.dev/docs/guides/vercel).

## Git Hooks and Formatting

- Autofix locally: `pnpm check` or `pnpm lint:fix`
- CI-safe lint: `pnpm lint`

## Project Structure

```
feedline-monorepo/
├── apps/
│   ├── web/         # Frontend application (React + TanStack Router)
│   └── server/      # Backend API (Hono, TRPC)
├── packages/
│   ├── ui/          # Shared shadcn/ui components and styles
│   ├── api/         # API layer / business logic
│   ├── auth/        # Authentication configuration & logic
│   └── db/          # Database schema & queries
```

## Available Scripts

- `pnpm dev`: Start all applications in development mode
- `pnpm build`: Build all applications
- `pnpm lint`: Non-mutating Biome check
- `pnpm check` / `pnpm lint:fix`: Biome with autofix
- `pnpm check-types`: Typecheck packages and apps
- `pnpm test:unit` / `pnpm test:integration` / `pnpm test:e2e`: Test suites
- `pnpm dist:guard`: Assert web dist has no challenge reference dumps
- `pnpm ci`: Run the local CI-equivalent gate set
- `pnpm dev:web` / `pnpm dev:server`: Start a single app
- `pnpm db:start` / `pnpm db:push` / `pnpm db:studio`: Database helpers
- `pnpm docker:*` / `pnpm deploy:*` / `pnpm env:*`: Deploy helpers
- `cd apps/web && pnpm generate-pwa-assets`: Generate PWA assets
