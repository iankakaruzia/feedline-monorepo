# PER-48 Keyboard Navigation, Shortcut Help And Command Palette Design

## Goal

Make the core reading workflows fast for a keyboard, without taking a single key
away from a text field, a screen reader, or a pointer.

## Source requirements

- Linear issue: [PER-48](https://linear.app/ikro-personal/issue/PER-48/implement-keyboard-navigation-shortcut-help-and-command-palette)
- Core requirement 18, Keyboard Navigation: [Linear document](https://linear.app/ikro-personal/document/spec-core-requirements-e37981c15449)
- Accessibility: [Linear document](https://linear.app/ikro-personal/document/guidance-accessibility-c11dc48dff34)
- Brand kit: [Linear document](https://linear.app/ikro-personal/document/guidance-brand-kit-700a2da53b8b)

## The thing that did not exist

Two shortcuts shipped before this: `/` focused search (PER-52) and `s` saved the
open article (PER-47). Each was a predicate in its own file — `search-hotkey.ts`
and `bookmark-hotkey.ts` — with its own copy of `EDITABLE_TAGS` and
`isEditableTarget`, and its own `document.addEventListener("keydown")` in the
component that cared. That shape does not extend: it has no way to express that
`s` means one thing after `g` and another on its own, no place a `?` overlay
could read the shortcut set from, and no answer to which of several mounted
screens a keystroke belongs to.

There was also no dialog primitive. The only modals in the application are two
hand-rolled `role="dialog"` divs in `/feeds` with a duplicated Tab-cycling focus
trap. Adding a third and a fourth copy for the overlay and the palette was not on
the table.

## Layers

| Layer | Module |
| --- | --- |
| What a keystroke means | `apps/web/src/lib/shortcuts.ts` |
| Where the cursor lands | `apps/web/src/lib/item-cursor.ts` |
| What the palette offers | `apps/web/src/lib/command-actions.ts` |
| The one listener, and the overlays | `apps/web/src/components/shortcuts-provider.tsx` |
| Claiming keys for a screen | `apps/web/src/lib/use-item-shortcuts.ts` |
| The overlays themselves | `apps/web/src/components/shortcut-help.tsx`, `command-palette.tsx` |
| Shared primitives | `packages/ui/src/components/dialog.tsx`, `command.tsx` |

## Decisions

### The cursor is DOM focus

`j` and `k` move real focus to the row's `<li>`, which carries `tabindex="-1"`.
Nothing in React remembers which row is selected.

Everything the acceptance criteria ask for then comes from the browser rather
than from code that has to keep two things agreeing. The focus ring is the
visible indicator. `scrollIntoView({ block: "nearest" })` on the focused row is
the scroll. A screen reader announces the row on focus, because that is what
focus is for. Only one element can hold focus, so the cursor cannot be in two
places. And the pointer moves the cursor for free: clicking a row's link or
button focuses that control, which is inside the row, so the row containing focus
is still the row the reader means.

A row is focusable but not tabbable. Tab still steps through the title link and
the row's buttons exactly as it did before, and nothing is trapped.

The one thing the browser does not do is focus a `tabindex="-1"` element when a
pointer lands on its plain text — Safari does not, and the behaviour differs
across engines. So the row focuses itself on `pointerdown`, but only when the
pointer did not land on a control that will focus itself.

### `m`, `s` and `o` press the row's own controls

The item shortcuts do not call mutations. They find the focused row and click the
button inside it: `[data-item-read]`, `[data-item-save]`, `[data-item-open]`.

Four screens render these rows — the dashboard list, saved, search results, and
the digest — and each has its own optimistic update, its own live region, and in
one case its own undo. A keyboard path that called the mutations directly would
be a fifth implementation, and the first one to drift. Pressing the visible
control is what makes "keyboard and pointer never disagree" true by construction
rather than by care, and it is why the shortcuts inherit every announcement and
every undo without knowing they exist.

Enter is the exception in where it is handled, not in what it does: the row's own
`onKeyDown` claims it only when the row itself holds focus, so Enter on the title
link, the mark-read button or the save button still means what that control
means.

### One listener, asked one question

`ShortcutsProvider` owns the application's only keydown listener. It asks
`resolveShortcut(event, pending, now)` what the keystroke means and dispatches the
answer.

`resolveShortcut` is pure and total. It takes the clock as an argument rather than
reading one, so the `g` sequence's timeout is as testable as its keys, and it
takes and returns the pending prefix rather than remembering it, so the whole rule
is one function with no state of its own. This is what the repository's node-only
Vitest setup asks for, and it is why the sequence behaviour has unit tests at all.

The rules that are easy to get wrong, in the order they are applied:

- An IME composing a character is never a shortcut.
- Cmd/Ctrl+K is a chord, not a letter someone is typing, so it opens the palette
  from anywhere — including from inside the search field.
- Escape cancels a half-typed sequence but never claims the keystroke, because an
  open dialog is waiting for the same key and closing it is the more urgent
  meaning.
- A text field has first claim on every ordinary character, and a prefix started
  outside one does not survive the reader moving into it.
- `?` is matched by the character it produces and keeps the Shift that produced
  it, since `?` and `/` share one physical key on most layouts.

A prefix expires on the next keystroke rather than on a timer, so a `g` left
behind by a distraction cannot silently eat an `s` typed a minute later.

### Screens claim keys by offering handlers

A screen registers a *surface* — an object with any of `next`, `previous`, `open`,
`toggleRead`, `toggleBookmark`. The provider keeps a stack and hands each intent
to the most recent surface that answers to it, falling through to the one beneath.

Split view is why this is a stack and not a slot. The list and the reader are on
screen together: `s` should mean the article being read, while `j` should mean the
next row in the list beside it. Each screen says which keys are its own by which
handlers it offers, and the reader simply stops offering `j` and `k` when the
split pane appears. On the full-page article route it offers them again, where
they mean the previous and next article through the existing
`ingestion.itemNavigation` procedure.

The surface is read through a function at dispatch time rather than handed over
once, so a screen may hand in fresh closures on every render without
re-registering the keyboard.

### The registry is the source of truth for three readers

`SHORTCUTS` is one list. The listener dispatches from it, the `?` overlay renders
from it, and the palette shows hints from it. A shortcut in the listener but not
the overlay would be undiscoverable; one in the overlay but not the listener would
be a lie.

Chords are stored as sequences of tokens, so `g h` renders as two keys pressed in
order rather than one combination. The token `Mod` is written out per platform at
render time — `⌘` or `Ctrl` — because the registry is shared by every machine and
the key is not.

### Base UI, not a third focus trap

The overlay and the palette are built on Base UI's dialog and autocomplete, both
already installed with `@base-ui/react`. The focus trap, the restoration of focus
to whatever the reader was on, the combobox roles, and the arrow-key handling are
the library's. `packages/ui` gains `dialog.tsx` and `command.tsx`, so the
application's first real dialog primitive lands where every other primitive lives
and is available to replace the two hand-rolled traps in `/feeds` later.

The palette's empty state stays mounted whether or not there are results, because
it is the live region that announces the difference. Its padding therefore belongs
to the message inside it, not to the element, or an empty region would leave a gap
above every result.

### The palette navigates and lays out; it does not act

Cmd/Ctrl+K offers destinations, every category, every feed, and the three layouts.
Nothing else. Every entry is a navigation or a preference, so nothing that would
need undoing ever sits one Enter away from a reader typing at speed. Marking
everything read, signing out and OPML stay where they are, behind a control that
was deliberately put somewhere.

A group with nothing in it is left out rather than rendered empty: a reader with
no categories should not scroll past a heading promising some.

## Accessibility

- The cursor is real focus, so the row is announced, the ring is the platform's,
  and nothing needs a live region to describe where the cursor went.
- The row's ring is inset rather than offset. A row is full-bleed, and the
  application's usual offset ring would draw over its neighbours and, inside the
  split pane, past the edge that scrolls. It uses `:focus` rather than
  `:focus-visible` so that pointing at a row shows the cursor too.
- Rows stay semantic `<li>` elements inside a labelled `<ul>` with real links. No
  ARIA list or listbox roles are introduced, so modifier-click and middle-click
  keep working.
- Every shortcut has a visible control on screen. Nothing is reachable only by
  keyboard.
- The `?` overlay documents the screen-reader story rather than leaving a reader
  to discover it: in NVDA and JAWS these single keys reach Feedline from focus
  mode, while browse mode keeps them for its own navigation; VoiceOver passes
  them through. The header carries a button that opens the same overlay, so the
  shortcut set is discoverable without knowing a shortcut.
- Focus opens on the reference itself rather than on the close button, so the
  arrow keys scroll the list straight away and the dismiss control is one Tab
  behind it.
- While an overlay is open the list keys do nothing, so nothing moves behind a
  modal.
- Both overlays honour `prefers-reduced-motion`.

## Verification

- `apps/web/src/lib/shortcuts.test.ts` — every single key and its id; the palette
  chord on both modifiers, on a capital K, and from inside a field; modifier, IME
  and text-field exemptions for ordinary keys; `?` keeping its Shift; each `g`
  sequence; `g s` winning over a bare `s`; an unmatched second key; cancel on
  Escape without claiming it; the prefix dropped on entering a field and kept
  through an IME; completion at the timeout boundary and expiry one millisecond
  past it; the registry's group, uniqueness and completeness invariants.
- `apps/web/src/lib/item-cursor.test.ts` — stepping, both ends clamping rather
  than wrapping, starting from no cursor in each direction, an empty list, and a
  list of one.
- `apps/web/src/lib/command-actions.test.ts` — the fixed destination order,
  uniqueness of values across groups, categories, feeds gathered from every
  category and from none and sorted, a renamed feed's label, groups omitted when
  empty, the shape before navigation loads, and each layout hint.
- `e2e/keyboard.spec.ts` — `j`/`k` walking and clamping; the cursor visible and
  scrolled into view at the end of a long list; a pointer moving the cursor and
  `j` carrying on from it; Tab still reaching the row's controls; `m` and `s`
  writing through the row's own controls; `o` and Enter opening; the item keys
  doing nothing with no cursor; each `g` sequence; a sequence abandoned by Escape
  and by timeout; `/` reaching search; every shortcut key typing itself inside a
  field; the `?` overlay's contents, its focus restoration, and the list keys
  being inert behind it; the header button; the palette opening on the chord,
  reaching a feed, a category and a layout by name, its empty state, opening from
  inside a text field, and restoring focus to the row on Escape.
- Manual — the two overlays at 1280×900 in light and dark.

## Out of scope

Replacing the two hand-rolled focus traps in `/feeds` with the new dialog
primitive, shortcuts on unauthenticated pages, a customisable key map, and
`m`-in-the-reader, which has no mark-read control to press.
