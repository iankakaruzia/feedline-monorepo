# PER-48 Keyboard Navigation, Shortcut Help And Command Palette

- Linear: [PER-48](https://linear.app/ikro-personal/issue/PER-48/implement-keyboard-navigation-shortcut-help-and-command-palette)
- Branch: `iankakaruzia/per-48-implement-keyboard-navigation-shortcut-help-and-command`
- Design: [`2026-09-09-per-48-keyboard-navigation-design.md`](../specs/2026-09-09-per-48-keyboard-navigation-design.md)

## Context

Two shortcuts already shipped, each as its own predicate file with its own copy of
the "is the reader typing?" rule and its own document listener. PER-48 needs a
compound sequence, an overlay that can list the whole set, a palette, and a way to
decide which of several mounted screens a keystroke belongs to. None of that fits
the old shape, so the keyboard becomes one layer and the two predicates fold into
it.

## Decisions taken

| Decision | Choice |
| --- | --- |
| The cursor | DOM focus on the row's `<li>`, `tabindex="-1"`; no React selection state |
| `m`, `s`, `o` | Click the row's own visible control, found by data attribute |
| Enter | Handled by the row, and only when the row itself holds focus |
| The rule | One pure `resolveShortcut(event, pending, now)`; the caller owns `pending` |
| The listener | One, in `ShortcutsProvider` |
| Claiming keys | A stack of surfaces; the topmost that offers a handler wins |
| Reader `j`/`k` | Previous and next article, except in split, where the list has rows |
| Which lists | Dashboard, saved, search and digest — all four render `FeedItemRow` |
| Palette scope | Destinations, categories, feeds, layouts; nothing that needs undoing |
| Overlays | Base UI dialog and autocomplete, added to `packages/ui` |

## Architecture

| Layer | Module |
| --- | --- |
| Registry and rule | `apps/web/src/lib/shortcuts.ts` |
| Cursor arithmetic | `apps/web/src/lib/item-cursor.ts` |
| Palette contents | `apps/web/src/lib/command-actions.ts` |
| Listener and overlay state | `apps/web/src/components/shortcuts-provider.tsx` |
| Surface registration, row props | `apps/web/src/lib/use-item-shortcuts.ts` |
| Overlays | `apps/web/src/components/shortcut-help.tsx`, `command-palette.tsx`, `shortcut-keys.tsx` |
| Primitives | `packages/ui/src/components/dialog.tsx`, `command.tsx` |

## Steps

1. **The rule and the registry.** `shortcuts.ts` with `SHORTCUTS`, `formatChord`,
   `PREFIX_TIMEOUT_MS` and `resolveShortcut`, plus `item-cursor.ts` with
   `nextCursorIndex`. Unit tests for both.
2. **The palette's contents.** `command-actions.ts` with `buildCommandGroups`
   returning targets as data rather than closures, and its unit tests.
3. **The primitives.** `dialog.tsx` and `command.tsx` in `packages/ui`, on Base UI.
   The web app never imports `@base-ui/react` directly; every other primitive
   lives here and this one does too.
4. **The listener.** `ShortcutsProvider` with the surface stack, mounted in
   `_auth/route.tsx` inside `GuestConversionProvider` and around `AppShell`.
5. **The overlays.** `shortcut-help.tsx` rendering from the registry,
   `command-palette.tsx` from `buildCommandGroups`, `shortcut-keys.tsx` for the
   `<kbd>` rendering both share.
6. **The rows.** `itemRowProps` and `ITEM_ROW_CURSOR_CLASSES` onto both variants
   in `feed-item-row.tsx`; `data-item-open`, `data-item-read` and `data-item-save`
   onto the controls the shortcuts press.
7. **The screens.** `useItemShortcuts()` in `feed-item-list.tsx`, `search.tsx`,
   `saved.tsx` and `digest.tsx`; an explicit surface in the article route.
8. **The fold.** Delete `search-hotkey.ts` and `bookmark-hotkey.ts`, move the `/`
   listener out of `AppShell`, and move the `s` listener out of the article route.
   `AppShell` gains a button that opens the overlay.
9. **The tests and the words.** `e2e/keyboard.spec.ts`, this plan, the design, and
   a README section.

## Non-goals

- Replacing the two hand-rolled focus traps in `/feeds` with the new dialog
  primitive. They work, and rewriting them is not what PER-48 asks for.
- Shortcuts outside the authenticated shell.
- A customisable key map.
- `m` while reading: the reader has no mark-read control for it to press.
