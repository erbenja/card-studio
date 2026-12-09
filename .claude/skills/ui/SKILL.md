---
name: ui
description: UI principles for Card Studio's web interface (generator/ui: index.html, app.js, style.css) — layout that doesn't jump when things appear or disappear, button labels, naming, colors and contrast, dialogs, remembered choices, and how to check a UI change in a real browser. Use it whenever adding or changing anything the user sees in the Studio — a button, field, toggle, menu, dialog, badge, list or table column — even if the request is only "add a toggle for X" or "move this button".
---

# Card Studio UI principles

The Studio is a dark, dense editor people use for long sessions. These rules come from what its users asked for; follow
them for every new or changed piece of UI, and check the result in a browser (see the end).

## 1. Nothing jumps when something appears or disappears

UI that shows up or goes away **must not move the elements around it**. A field that appears for some cards, a label
that changes length, a list that grows: the rest of the screen stays where it was.

- **Conditional fields in a grid or form**: keep their place and hide them with `visibility: hidden` (a class such as
  `.off`), not `hidden` / `display: none`, so the next fields don't slide into the gap. Example: the **Holo stamp**
  field next to **Rarity** is invisible for common/uncommon cards, and the collector fields never move.
- **Buttons whose label changes** ("All symbols" ↔ "Fewer"): render both labels stacked in the same grid cell
  (`display: inline-grid`, each `span` in `grid-area: 1 / 1`) and hide the inactive one with `visibility`, so the
  button keeps the width of the longer label.
- **Badges and counts** (history step count, Save dot): position them absolutely on their button so they don't change
  the button's size.
- **Floating notes and popups** (the random-values tip, menus): `position: fixed` / popovers over the page, never
  inserted into the layout.
- **Dialogs with switchable views** (Card library grid ↔ table, Art library): one fixed size
  (`width: 96vw; height: 86vh`), whatever the content.
- **Scrolling lists keep their headers**: the title row stays put and only the list scrolls under it; table column
  headers stick (`position: sticky` inside the element that scrolls — an `overflow` box in between breaks sticky).
- Only let content reflow when the user asked for more of it (e.g. opening **All symbols** pushes the fields below
  down — that's the point of the click).

## 2. Labels and naming

- Button labels have **no trailing "…"**: "Upload theme", "Import CSV", "Choose images or ZIP".
- Buttons that rename, download, export or import carry an icon before the label, from the sprite at the top of
  `index.html`: `<svg class="ico" aria-hidden="true"><use href="#i-download"/></svg>` (`i-download`, `i-export`,
  `i-import`, `i-rename`). Don't set such a button's `textContent` from code (it drops the icon); keep its label fixed.
- Name things by what the user gets, in the same words everywhere: **Card library** and **Art library** (never just
  "library" when it could be either), **New card**, **Import card image**. When renaming, update every mention: buttons,
  tooltips, toasts, confirm dialogs, empty states, README, changelog.
- Tooltips (`title`) say what happens, briefly; include the shortcut when there is one ("Undo (Ctrl+Z)").
- Messages are short. A one-time note gets a title and one sentence, plus its actions ("Turn off now", "Don't show again").

## 3. Color and contrast

- Text on colored buttons needs **at least 4.5 : 1** contrast (WCAG AA). Check it (relative luminance) before picking a
  color; white on `#18803f` (New card) is 5 : 1. Light text on a bright fill is the usual failure.
- Colors have fixed meanings: green = saved / ok / start (New card, **Saved** badge), amber (`--accent`, `#f0c56b`) =
  needs attention / unsaved, red (`--danger`) = delete or error, grey = neutral / not yet relevant.
- Dark symbols on the dark panel (energy, loyalty, black-on-transparent icons) get a light backing so they stay visible.

## 4. Dialogs, menus and controls

- Library windows (`dialog.library`) close on **Esc** and on a **click outside** — through the dialog's `cancel` event,
  so a busy dialog can refuse. A drag that starts inside and ends outside doesn't close it.
- Closing a dialog returns focus to whatever had it: read anything that depends on "the last focused field" **before**
  calling `close()`.
- Shortcut rows (symbol palettes, **Text codes…**) insert into **their own field** only — the mana cost row never writes
  into the rules text and vice versa.
- Keyboard shortcuts don't steal a text field's own behavior (Ctrl+Z inside an input stays the input's undo).
- Settings and app-wide toggles live in the gear menu (top right).
- **New features get a first-time tip**: `tips.hint(id, anchor, title, text)` (ui/tips.js) where the feature first shows —
  one or two sentences, shown once, remembered in `seenTips`. Add a tour step to `TOUR` (app.js) for anything central to
  the editor. Tips are popovers placed next to their element (inside its dialog when it has one), so they never move
  the page.

## 5. State the user can trust

- Show state where the user looks: the save badge by the card name (**Saved** / **Unsaved changes** / **Not saved** /
  **New card**), the history step that matches the saved card tagged **Saved**.
- Remember the user's choices across sessions with `saveSetting(key, value)` (workspace `settings.json`) and restore
  them in `applySettings`: views, sort orders, hidden columns, toggles, "don't show again".
- A new option on a card defaults to the old behavior, so existing cards look the same until the user changes them.
- A field that exists in the editor also belongs in the Cards table, bulk edit and CSV import/export when it makes
  sense for many cards at once.

## Checking a UI change

Don't call it done from the code alone. Start the Studio on a scratch workspace (never the real `workspace/`), drive it
with Playwright (system Chrome: `chromium.launch({ channel: 'chrome' })`) from a temporary script in `generator/`, and:

1. **Screenshot** the changed area (`page.screenshot({ clip })` or `element.screenshot()`) and look at it.
2. **Measure jumps**: read `getBoundingClientRect()` of the neighbouring elements before and after showing/hiding the
   new thing (measure relative to their container, or without scrolling in between). They must not move.
3. **Exercise it**: click the controls, reload to check remembered choices, check `pageerror` is empty.
4. Run `npm test` (Node 24: `fnm exec --using=24 npm test`) and add a `CHANGELOG.md` line (changelog skill).
