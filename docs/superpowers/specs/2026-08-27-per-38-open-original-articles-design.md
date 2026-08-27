# PER-38 Open Original Articles And Render Sanitized In-App Content Design

**Status:** Approved by the product owner on 2026-08-27

## Outcome

Let subscribed feed items with full content open in an accessible in-app reader while excerpt-only items clearly lead to their original source.

## Source Requirements

- Linear issue: [PER-38](https://linear.app/ikro-personal/issue/PER-38/open-original-articles-and-render-sanitized-in-app-content)
- Core requirements, Article View and Responsive Design: [Linear document](https://linear.app/ikro-personal/document/spec-core-requirements-e37981c15449)
- UI/UX patterns: [Linear document](https://linear.app/ikro-personal/document/guidance-uiux-patterns-de5d1e0ae0f8)
- Accessibility: [Linear document](https://linear.app/ikro-personal/document/guidance-accessibility-c11dc48dff34)
- Brand kit: [Linear document](https://linear.app/ikro-personal/document/guidance-brand-kit-700a2da53b8b)

## Architecture

### API and persistence boundary

The existing paginated `ingestion.items` query remains body-free for list performance. Its item projection gains `hasContent`, a boolean derived from `contentHtml is not null`, so the client can select the correct destination without fetching article bodies.

Add a protected `ingestion.item` query accepting `{ itemId: string }`. `feedRepository.getItem(ownerId, itemId)` joins `subscription`, `feed`, and `feedItem`, requires both the protected owner and the subscribed item ID, and returns:

```ts
{
  id: string;
  title: string;
  contentHtml: string | null;
  author: string | null;
  itemUrl: string | null;
  publishedAt: Date | null;
  receivedAt: Date;
  sourceTitle: string;
  sourceUrl: string;
  iconUrl: string | null;
}
```

Unknown, deleted, or unsubscribed items return `NOT_FOUND`; the API does not reveal whether an item exists for another owner. `contentHtml` is already normalized by `@feedline-monorepo/feed-ingestion` using its explicit tag, attribute, and URL-scheme allowlist. The client renders only this persisted normalized value.

### Routes and data flow

Add the protected dynamic route `/dashboard/articles/$itemId`. The feed list links full-content items to this route with TanStack Router `Link`; excerpt-only items continue to use the original `itemUrl` in a new tab. The reader provides a visible back link and an explicit original-source link with `target="_blank" rel="noopener noreferrer"`.

PER-40 owns next/previous reader navigation, so this slice does not add reader navigation state or controls.

## UI Design

The reader uses the existing application shell and brand tokens, with a restrained reading column capped by `--content-max-width`. UI metadata stays in Inter; article content uses Georgia/Charter. The structure is:

```text
Back to all items

Article title
Author · Source · publication date
Open original article
────────────────────────────
Article headings, paragraphs, lists, quotes, links, images, and code
```

The article has one `h1`, a semantic `article` landmark, a metadata definition/list structure, and a live loading/error status. Missing author and publication date receive explicit fallback labels. A missing body never displays raw input; it displays a plain explanation and the source link when available.

Scoped reader styles provide comfortable line length, paragraph and heading rhythm, underlined links, responsive media with preserved aspect ratio, overflow-safe code blocks/tables, and mobile margins. No content element can create page-level horizontal scrolling.

## Error Handling and Security

- Detail query failures show a specific unavailable/not-found panel and a route back to the item list.
- Missing content shows an excerpt-only message rather than an empty raw HTML container.
- Sanitizer behavior remains covered for scripts, event handlers, dangerous URLs, tracking pixels, ad/navigation chrome, and unsupported tags.
- External links use safe opener behavior; in-app navigation uses real router links.
- Article images use feed-provided alt text or `alt=""`, explicit dimensions where supplied, and lazy loading.

## Testing

- Repository/API tests cover owner isolation, detail metadata, missing items, `hasContent`, and body exclusion from list rows.
- Web tests cover title/source/date fallbacks and full-content versus excerpt-only link selection.
- Playwright tests cover full HTML, excerpt-only, code-heavy, image-heavy, missing author/date, XSS fixtures, unsupported markup, mobile width, and keyboard/screen-reader order.
- Run `pnpm lint`, `pnpm check-types`, `pnpm test:unit`, `pnpm build`, `pnpm dist:guard`, `pnpm test:integration`, and the targeted Playwright tests.
