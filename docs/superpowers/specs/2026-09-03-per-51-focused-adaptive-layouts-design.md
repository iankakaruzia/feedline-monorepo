# PER-51 Focused-Adaptive Layouts Design

**Status:** Approved by the product owner on 2026-09-03

## Outcome

Support calm reading and fast scanning from one reading surface without multiplying confusing layout choices. Feedline ships exactly three layouts — Standard, Compact, and Split — behind a single global preference whose effective form adapts to the viewport.

This design implements PER-51 only. Keyboard navigation and the command palette (PER-48) and guest layout switching in the conversion flow (PER-44) build on the layout contract established here.

## Source Requirements

- Linear issue: [PER-51](https://linear.app/ikro-personal/issue/PER-51/implement-focused-adaptive-standard-compact-and-split-layouts)
- Design challenge 3, Layout Customization: [Linear document](https://linear.app/ikro-personal/document/spec-design-challenges-cae95e0bbbb4)
- UI/UX patterns: [Linear document](https://linear.app/ikro-personal/document/guidance-uiux-patterns-de5d1e0ae0f8)
- Accessibility: [Linear document](https://linear.app/ikro-personal/document/guidance-accessibility-c11dc48dff34)
- Brand kit: [Linear document](https://linear.app/ikro-personal/document/guidance-brand-kit-700a2da53b8b)

## Existing Groundwork

The preference already round-trips, but nothing in the reading UI consumes it.

- `user_preference.layout` persists per owner with a `revision` column, row-locked updates, and a `CONFLICT` error on a stale revision (PER-23).
- Cross-tab reconciliation runs over a `feedline-preferences:{ownerId}` `BroadcastChannel`.
- Guests are real anonymous Better Auth users, so the same table and the same protected procedures serve them. No guest-specific preference storage is needed.
- The reading surface is `FeedItemList` at `/dashboard/` and `ArticleReader` at `/dashboard/articles/$itemId`, with `?category` and `?feed` as inherited search params.

The only control today is a raw `<select>` on `/feeds`.

## Why Three Layouts

The design challenge lists six candidate layouts. Feedline ships three, and the constraint that decides it is the data: list items carry no image or thumbnail field, only `iconUrl`, a 20px source favicon. A card or magazine grid would be mostly empty frames for the many feeds that publish no imagery, which is exactly the failure the acceptance criteria call out. Every Feedline layout is typographic, so a feed without images is never a degraded feed.

That leaves density and focus as the axes that matter to someone who reads for a living:

- **Standard** — the calm default. Source, title, two-line excerpt, relative time, actions.
- **Compact** — the scanning mode. Drops the excerpt and tightens spacing; preserves source, title, time, read state, and actions.
- **Split** — list and reader side by side, for triaging a backlog on a large screen.

The preference is global rather than per-category. Per-category layouts would mean the same list changes shape as a reader moves through the sidebar, trading a small expressive gain for a constant orientation cost — the opposite of the calm, well-organized desk the brand kit asks for.

## Layout Resolution

`resolveLayout(preferred, isWideViewport)` is pure and total:

| Preferred | 72rem and wider | Narrower than 72rem |
| --- | --- | --- |
| `standard` | standard | standard |
| `compact` | compact | compact |
| `split` | split | standard |

Below 72rem, Split degrades to the focused single-column Standard list and articles open on their own full-width route. A resize never rewrites the stored preference, so widening the window restores the split view. The switcher continues to show Split as the selected option and explains that it needs a wider window.

72rem derives from the layout tokens: `--sidebar-width` 16.25rem, plus a 22rem list pane, plus a reader pane of at least 30rem, plus gutters. Narrower thresholds produce a reader column too tight for long-form text.

Viewport width is observed through a `matchMedia` hook built on `useSyncExternalStore`. This is the application's first media query in JavaScript; every other responsive behavior stays CSS-only, and this one exists because Split changes what is rendered, not merely how it is styled.

## Row Design

### Standard

Unchanged in substance from PER-41: a narrow source rail, the source name as an uppercase kicker, the title as a real link, a two-line excerpt, and a right-aligned relative `<time>`.

### Compact

One scannable line per item. The excerpt is removed; source, title, time, read state, and actions remain. Titles truncate within a `min-w-0` column. The mark-read control becomes icon-only with an `aria-label` naming the item, inside a 44px hit area so the touch-target minimum holds on small screens.

### Read and unread

Read state today is carried by muted text plus visually hidden "Read"/"Unread" text, with no visual marker. That is workable while every row has an excerpt, untenable once Compact removes it, and short of the accessibility requirement that unread state not rely on color alone.

Two distinct devices, applied consistently across all three layouts:

- **Unread** — a filled dot in a fixed-width gutter, so read rows do not reflow, plus title weight, plus the existing visually hidden text.
- **Selected** (Split only) — a left accent bar and `aria-current="true"` on the row's link.

Unread and selection are different signals and get different marks. The dot uses the `--unread-indicator` brand token, which the brand kit defines and the application has not used until now.

## Split View Architecture

Selection is already URL state (`$itemId`) and filters are already inherited search params, so preserving both across a layout change requires no new state, only correct rendering.

`/_auth/dashboard.tsx`, today a pass-through layout route, becomes the pane container:

- Split active: two panes — the list with compact rows and a `selectedItemId`, and `<Outlet />` for the reader.
- Otherwise: `<Outlet />`, exactly as before.

`/_auth/dashboard/index.tsx` renders the list when Split is inactive and a reader placeholder when it is active, so the list mounts exactly once in either arrangement and its query cache is never duplicated.

The article route hides its "Back to items" link in Split, where the list is already adjacent.

### Scrolling

The root layout provides a single scroll container, `<main id="main-content">`. In Split the pane container is full height with hidden overflow and each pane scrolls independently, which requires a `min-h-0` chain through the app shell's content wrapper. Outside Split the existing single-scroll behavior is preserved unchanged.

## Preserving Position Across a Switch

Selection and filter survive because they live in the URL. Reading position is preserved best-effort: the list's scroll offset is captured as a ratio before the layout changes and restored after paint, and in Split the selected row is additionally scrolled into view with `block: "nearest"`. Row heights differ between densities, so an exact pixel offset is not meaningful across a density change; the ratio keeps the reader near the same place in the list, which is what the acceptance criterion asks for.

## Avoiding Layout Shift

The preference resolves asynchronously. Rendering Standard and then flipping to Compact would be a visible shift on every cold load, so the list renders skeletons until both the preference query and the first item page settle, and the skeleton adopts the resolved layout's row geometry as soon as it is known. Each variant declares its own `contain-intrinsic-size` alongside the existing `content-visibility: auto` treatment.

## Naming

The persisted enum is renamed from `comfortable` to `standard` so the database, the Zod schema, the interface, and this specification use one word. A migration rewrites existing rows and the column default. `buildPreferenceSnapshot` already falls back to the default when a persisted value is not recognized, so any row that escapes the migration degrades to Standard rather than failing.

## Persistence

The switcher reuses `preferences.update` with the current `revision` and the established optimistic-apply, rollback-on-error, reconcile-on-conflict pattern, and announces changes on the existing preferences broadcast channel. It is a second writer alongside the settings page; the server's row lock and revision check, plus the broadcast, already reconcile them.

Authenticated users keep the preference indefinitely. Guests keep it for the life of the browser-session cookie, which is the documented guest boundary.

## Accessibility

- The switcher is a real radio group: a `<fieldset>` with a visually hidden `<legend>` and three `<input type="radio">` controls with visible labels and decorative icons. Grouping, arrow-key navigation, and state announcement are native rather than hand-managed.
- Layout changes are announced through the existing polite live region.
- Rows remain semantic list items and titles remain real links, so modifier-click and middle-click keep working.
- Focus stays visible in both panes, tab order runs switcher, then list, then reader, and Split introduces no focus trap.
- Every layout holds at 200% zoom and under `prefers-reduced-motion: reduce`.

## Testing Strategy

- **Unit** — the resolution matrix including the Split fallback, row-variant mapping, and the renamed enum in both the API and web preference helpers.
- **Integration** — the existing layout round-trip, stale-revision rejection, and guest-boundary tests continue to pass against the renamed values.
- **End-to-end** — switching each layout and asserting row shape; persistence across reload; persistence within a guest session; 320/768/1440 widths with no horizontal overflow; one pane at 768 and two at 1440 for Split; selection and filter surviving a switch; keyboard-only operation of the switcher.
- **Manual** — 200% zoom, reduced motion, very long titles without excerpts, a feed with no favicon, tab order through both panes, and an automated audit on `/dashboard` in each layout.

## Commands

The repository gates from `README.md`: `pnpm lint`, `pnpm check-types`, `pnpm test:unit`, `pnpm build`, `pnpm dist:guard`, `pnpm test:integration`, and `pnpm test:e2e`.
