# Open Original Articles And Render Sanitized In-App Content Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let subscribed feed items with full content open in an accessible in-app reader while excerpt-only items clearly open their original source safely.

**Architecture:** Keep the existing paginated list query body-free and add a separate protected detail query keyed by item UUID. The detail query joins the item to an owner-scoped subscription and feed, returns the already normalized HTML plus article metadata, and the reader route renders it inside a constrained semantic article surface. The list projection gains only a `hasContent` flag so navigation can choose the correct destination without fetching article bodies.

**Tech Stack:** TypeScript, Hono/tRPC, Drizzle/PostgreSQL, React 19, TanStack Router, TanStack Query, Tailwind CSS, Vitest, Playwright, `sanitize-html`.

**Spec:** `docs/superpowers/specs/2026-08-27-per-38-open-original-articles-design.md`

## Global Constraints

- All article HTML is external feed data and must remain sanitized before rendering.
- Every detail query must derive ownership from protected server context and reject unknown or unsubscribed items as not found.
- Original-source links open in a new tab with `rel="noopener noreferrer"`.
- Reader markup must use semantic headings, paragraphs, lists, links, images, and code blocks where supplied.
- Images require explicit dimensions when available, responsive sizing, alt text or decorative empty alt, and lazy loading below the initial viewport.
- The reader must not expose raw HTML when content is missing or unsupported.
- Preserve the existing Inter UI tokens and Georgia/Charter reader typography from the Linear Brand Kit.
- Respect keyboard focus visibility, reduced motion, responsive layout, and screen-reader reading order.

---

### Task 1: Add the owner-scoped article detail contract

**Files:**
- Modify: `packages/db/src/feed-repository.ts`
- Modify: `packages/db/src/item-pagination.ts`
- Modify: `packages/api/src/routers/ingestion.ts`
- Modify: `packages/db/src/feed-repository.test.ts`
- Modify: `packages/api/src/routers/ingestion-router.test.ts`
- Test: `packages/db/src/feed-repository.integration.test.ts`

**Interfaces:**
- Produce `itemDetailInputSchema` with `{ itemId: z.uuid() }`.
- Produce `feedRepository.getItem(ownerId: string, itemId: string)` returning `{ id, title, contentHtml, author, itemUrl, publishedAt, receivedAt, sourceTitle, sourceUrl, iconUrl }` or `null`.
- Produce protected `ingestion.item` accepting the detail input and translating `null` to `TRPCError({ code: "NOT_FOUND", message: "Feed item was not found" })`.
- Extend `ingestion.items` rows with `hasContent: boolean`, derived from `contentHtml is not null`, without selecting or returning `contentHtml`.

- [ ] **Step 1: Write failing repository/API tests**

Add tests that assert the detail query returns metadata and sanitized body for the subscribed owner, returns `null` for another owner or unknown item, and that the router passes the protected owner while mapping a missing item to `NOT_FOUND`. Add a list projection assertion for `hasContent` in the existing integration list coverage.

- [ ] **Step 2: Run the targeted tests and verify failure**

Run: `pnpm exec vitest run packages/db/src/feed-repository.integration.test.ts packages/api/src/routers/ingestion-router.test.ts`

Expected: FAIL because the detail repository method, schema, router procedure, and `hasContent` projection do not exist yet.

- [ ] **Step 3: Implement the minimal database/API contract**

Add the strict UUID input schema. Implement `getItem` with an inner join from `subscription` to `feed` and `feedItem`, filtering both `subscription.ownerId = ownerId` and `feedItem.id = itemId`. Select only the detail fields needed by the reader, including `contentHtml`; use `coalesce(subscription.customTitle, feed.title)` for `sourceTitle` and `feed.canonicalUrl` for `sourceUrl`. Add `hasContent` to `listItems` as a boolean SQL expression. Add the protected router procedure and preserve the existing cursor error handling.

- [ ] **Step 4: Run the targeted tests and verify success**

Run: `pnpm exec vitest run packages/db/src/feed-repository.integration.test.ts packages/api/src/routers/ingestion-router.test.ts`

Expected: PASS, including owner isolation, missing-item behavior, and body exclusion from list rows.

- [ ] **Step 5: Commit the contract**

Run:

```bash
git add packages/db/src/feed-repository.ts packages/db/src/item-pagination.ts packages/api/src/routers/ingestion.ts packages/db/src/feed-repository.test.ts packages/db/src/feed-repository.integration.test.ts packages/api/src/routers/ingestion-router.test.ts
git commit -m "feat: add protected article detail query"
```

### Task 2: Add reader presentation helpers and component

**Files:**
- Create: `apps/web/src/components/article-reader.tsx`
- Create: `apps/web/src/lib/article-reader.ts`
- Create: `apps/web/src/lib/article-reader.test.ts`
- Modify: `apps/web/src/components/feed-item-list.tsx`
- Modify: `apps/web/src/lib/feed-items.ts`

**Interfaces:**
- Produce `getArticleDate(value: Date | string | null, receivedAt: Date | string)` with relative and full localized labels, selecting publication date first and received date as fallback.
- Produce `getArticleTitle(title: string)` and `getArticleSource(sourceTitle: string)` fallbacks that never return an empty label.
- `ArticleReader` consumes the inferred `ingestion.item` output and renders the article header, metadata, body/fallback, and original-source action.

- [ ] **Step 1: Write failing helper/component tests**

Test title/source fallbacks, publication-date fallback, missing body behavior, and preservation of expected sanitized tags in the rendered body contract. Test that the feed list chooses `/dashboard/articles/$itemId` only when `hasContent` is true and otherwise keeps the external item URL.

- [ ] **Step 2: Run the targeted web tests and verify failure**

Run: `pnpm exec vitest run apps/web/src/lib/article-reader.test.ts apps/web/src/components/feed-item-list.test.ts`

Expected: FAIL because the helper module, reader component, and content-aware link behavior are not implemented.

- [ ] **Step 3: Implement presentation and content-aware list links**

Create `ArticleReader` with one `article` landmark, one `h1`, a metadata description/list, and an explicit original-source anchor. Render `contentHtml` only when present; otherwise show a plain-text fallback explaining that the feed supplied an excerpt only and link to the source if available. Use `dangerouslySetInnerHTML` only on the server-normalized `contentHtml` field. Update `FeedItemRow` so full-content titles use a TanStack Router `Link`, while excerpt-only URLs use an external `<a target="_blank" rel="noopener noreferrer">`; keep read-state mutation behavior for both paths.

- [ ] **Step 4: Run the targeted web tests and verify success**

Run: `pnpm exec vitest run apps/web/src/lib/article-reader.test.ts apps/web/src/components/feed-item-list.test.ts`

Expected: PASS with accessible fallbacks and correct internal/external destinations.

- [ ] **Step 5: Commit the reader presentation layer**

Run:

```bash
git add apps/web/src/components/article-reader.tsx apps/web/src/lib/article-reader.ts apps/web/src/lib/article-reader.test.ts apps/web/src/components/feed-item-list.tsx apps/web/src/lib/feed-items.ts
git commit -m "feat: add article reader presentation"
```

### Task 3: Add the authenticated reader route and responsive styling

**Files:**
- Create: `apps/web/src/routes/_auth/dashboard/articles/$itemId.tsx`
- Modify: `apps/web/src/index.css`
- Regenerate: `apps/web/src/routeTree.gen.ts`

**Interfaces:**
- The route reads `itemId` from `Route.useParams()` and fetches `trpc.ingestion.item.queryOptions({ itemId })`.
- The route renders loading, not-found/error, and success states around `ArticleReader`.

- [ ] **Step 1: Write failing route/e2e coverage**

Add `e2e/article-reader.spec.ts` with full-content coverage: the reader heading and metadata are visible, article links/images/code are rendered, the source link is safe, and keyboard order reaches the back/source/article links in sequence. Cover excerpt-only and missing-author/date fallbacks, XSS fixtures, mobile width, and unsupported markup.

- [ ] **Step 2: Run the targeted route tests and verify failure**

Run: `pnpm exec playwright test e2e/article-reader.spec.ts`

Expected: FAIL because the route and reader styling do not exist.

- [ ] **Step 3: Implement the route and CSS**

Create the protected dynamic route under `_auth`, using the existing auth layout. Render a visible “Back to items” router link, an `aria-live` loading status, a specific not-found/error panel with a return link, and the reader on success. Add scoped `.article-content` styles for Georgia/Charter body text, readable max width, heading hierarchy, paragraph/list spacing, blockquotes, responsive images, tables, pre/code blocks with horizontal containment, and visibly underlined links. Ensure mobile margins and `overflow-wrap` prevent horizontal page scrolling; do not add non-essential motion.

- [ ] **Step 4: Regenerate routes and run route verification**

Run: `pnpm exec biome check --write 'apps/web/src/routes/_auth/dashboard/articles/$itemId.tsx' apps/web/src/index.css apps/web/src/routeTree.gen.ts && pnpm exec playwright test e2e/article-reader.spec.ts`

Expected: PASS; generated route tree contains the new dynamic route and the reader is usable at mobile and desktop viewport sizes.

- [ ] **Step 5: Commit the route**

Run:

```bash
git add apps/web/src/routes/_auth/dashboard/articles apps/web/src/index.css apps/web/src/routeTree.gen.ts e2e/article-reader.spec.ts
git commit -m "feat: add authenticated article reader route"
```

### Task 4: Run full verification and accessibility review

**Files:**
- Modify: any files required by formatter/typecheck/test failures from Tasks 1-3 only.

- [ ] **Step 1: Run static checks**

Run: `pnpm lint && pnpm check-types && pnpm build && pnpm dist:guard`

Expected: PASS with no generated distribution challenge material.

- [ ] **Step 2: Run unit and integration checks**

Run: `pnpm test:unit && pnpm test:integration`

Expected: PASS, including sanitizer, repository, API, and reader helper coverage.

- [ ] **Step 3: Run relevant browser checks**

Run: `pnpm test:e2e -- e2e/article-reader.spec.ts e2e/feed-list.spec.ts`

Expected: PASS for full-content, excerpt-only, external-source, XSS, keyboard, mobile, and existing list flows.

- [ ] **Step 4: Review changed UI files against the Web Interface Guidelines**

Review `apps/web/src/components/article-reader.tsx`, `apps/web/src/components/feed-item-list.tsx`, `apps/web/src/routes/_auth/dashboard/articles/$itemId.tsx`, and `apps/web/src/index.css`. Confirm every interactive control has a visible focus state, every image has dimensions and alt text, links are real anchors, async states are announced, and no raw HTML or horizontal overflow is exposed.

- [ ] **Step 5: Commit verification fixes**

Run:

```bash
git add apps packages e2e
git commit -m "test: verify article reader behavior"
```
