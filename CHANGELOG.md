# Changelog

## Unreleased

### Changed
- Card text: the `{elemid…}` code, which read a field of the old card editor rather than the card, is no longer drawn.

## v1.3.1 — 2026-12-10

- **Set code box**: a set's Assigned symbol sits in a slot beside its code, to assign, change or remove it, in the editor, Card library, bulk Edit and the Table view.
- **Own symbol**: a card's own choice of symbol is one control with a menu everywhere, now also a column in the Table view.

Plus a Set dropdown that lines up with the fields beside it.

### Changed
- Editor: the **Set code** is one box with the set's symbol in a slot on its left: click it to assign, change or
  remove the symbol every card of the set shows. The card's own choice, right beside it, is now **Own symbol**: one
  control showing the card's symbol, whose menu has **Choose**, **Upload** and **Use default**. While the set has a
  symbol, it shows the card's own choice dimmed with a lock, and its menu says why. Bulk **Edit** calls it **Own
  symbol** too.
- Card library and bulk **Edit** show a set's **Assigned symbol** and the **Own symbol** the way the editor does. In
  the Card library, the Assigned symbol sits in a slot inside the **Set** dropdown's box, replacing the separate
  **Set symbol** button. In bulk **Edit**, the **Set code** box has the slot for the typed set, and **Own symbol** is
  one control whose menu has **Choose**, **Upload** and **Use default**, plus the note on cards in sets with an
  Assigned symbol.
- Card library, Table view: each **Set code** cell is the editor's Set code box, with the slot on its left to assign,
  change or remove the set's **Assigned symbol** (shown in its rare variant, as everywhere else). A new **Own symbol**
  column holds the editor's control: **Choose**, **Upload** and **Use default** save the card at once, like a cell, and
  it is locked while the card's set has an Assigned symbol.

### Fixed
- Card library and Print: the **Set** dropdown is the same height as the fields beside it, with its text centered on
  the same line as theirs.

## v1.3.0 — 2026-12-09

- **Overview**: statistics for a set or your selection in the Card library: color, mana curve, card type and rarity.
- **Set dropdown** in the Card library to show one set's cards, with each set's symbol beside its code.
- **Assigned symbols**: give a set one symbol that all its cards show, from **Set symbol** beside the Set code.
- **Suggested values** for Set code, Language, Artist and Copyright, from the cards you saved.
- **Faster bulk changes**: bulk **Edit**, Table edits and CSV import save at once and re-render cards in the background.

Plus a **None** holo stamp choice, the default symbol in the Settings menu, a one-row Table header, sorting by mana cost and smaller library improvements.

### Added
- Collector info: **Holo stamp** has a third choice, **None**, for rare and mythic cards with no stamp at all: no tab
  and no oval under the text box, which then uses its full height. Also in bulk **Edit**, the Card library table and
  CSV import/export (`holo stamp`: none).
- Card library: an **Overview** view next to **Grid** and **Table** with statistics of the selected cards, or else of
  every card the filter and set show: card count, card color (a donut chart) and pips, mana curve, card type and
  rarity (each in its rarity's color), plus a per-set table when the cards come from several sets. Tokens are counted
  on their own. Panels side by side are the same height, and the Sets table takes a full row of its own.
  With cards selected, **Overview** in the selection bar shows their statistics.
- Card library: a **Set** dropdown next to the filter shows one set's cards in the Grid, Table and Overview. It starts
  at **All sets** each time the library opens.
- Set symbols: a set can have an **assigned symbol**. Every card of the set shows it, tokens included, whatever symbol
  the card chose; each card keeps its own choice and shows it again when the assignment is removed or the card moves to
  another set. Assign, change or remove it with **Set symbol** beside the editor's Set code (also for a code no saved
  card has yet) or next to the Card library's Set dropdown (one set chosen). The editor's Set symbol field then shows
  the symbol assigned to the set read-only, with a note naming the card's own choice; it follows the Set code as you
  type. Bulk **Edit** says how many selected cards keep showing an assigned symbol.
- Set symbols: a set's assigned symbol shows beside its code in the Card library's and Print's **Set** dropdown, the
  Overview, the Table's Set code column (in each card's rarity) and the Set code suggestions (editor, bulk **Edit**,
  Table). A set without one shows no symbol there.
- Re-rendering: after an assigned symbol or the default symbol changes, or a theme is deleted, the cards whose saved
  image shows an old symbol are re-rendered in the background, without asking. Cards whose image went out of date
  before (an earlier default symbol change) are found too, and get an **old symbol** tag in the Table.
- Editor, bulk **Edit** and the Card library's Table: **Set code**, **Language**, **Artist** and **Copyright** suggest
  the 50 values your saved cards used most recently, newest first. Typing filters them, and picking one fills the field
  (in the Table, it saves the cell); any other value can still be typed. Set code and Language turn upper case as you
  type. **Import settings…** adds the settings file's suggested values after yours instead of replacing them.

### Changed
- Card editor: the **Set code** field and the **Set symbol** button beside it each take half the row, lined up with
  the two columns of fields below them. Without an assigned symbol the button reads **Unassigned**, centered.
- Set symbol picker: a group of Set symbols (Zesty, Studio, your own) is now a **theme**: **Upload theme**,
  **Download theme**, **Delete theme**. Deleting a theme lists the sets that have one of its symbols assigned, with
  their card counts, and removes those assignments.
- Settings menu: **Re-render cards after updates** is now **Re-render cards automatically**.
- Settings menu: the default symbol is changed under **Default symbol…** (was **☆ Default** in the symbol picker). The
  editor's symbol picker only picks the card's own symbol, and each picker says what it changes: **Symbol for this
  card**, **Symbol for set ABC** or **Default symbol**.
- Bulk **Edit**, the Card library's Table and **Import CSV**: changes are saved at once and the cards are re-rendered in
  the background, so the dialog closes right away, with no progress bar. Until its new image is in, a card shows its old
  one with a **Re-rendering…** tag in the Grid and the Table. Cards the Studio didn't get to before it was closed are
  re-rendered the next time it starts, without asking.
- Collector line: the **Set code** and **Language** are saved in upper case, whether a card is saved from the editor,
  changed in **Edit** or a Table cell, or imported. Saved cards keep what they have until they are saved again. **Import
  CSV** compares them the same way, so "abc" in the file is no change for a card with "ABC".
- Card library: in Table view the header stays on one row from a 1280px-wide window up: **Export CSV** and
  **Import CSV** are now one **CSV** menu (**Export CSV**, **Import CSV**), and the "Card library" title no longer
  breaks over two lines.
- Print: the set dropdown says **No set code** for cards without a set code (was **No set**).
- Card library: the Table's **Mana** column is now **Mana cost**, and sorting by mana cost (Table header, the grid's
  **Sort** menu and so Print's order) goes by Mana value, then symbol by symbol: X first, then the generic number
  (smaller first), colorless, WUBRG, hybrid and Phyrexian, snow. `{W}` now comes before `{1}{W}` and `{2}` before `{10}`; cards
  with no mana cost come first, just before `{0}`, and last when sorting the other way.

## v1.2.2 — 2026-12-01

Fixes the badge by the card name, which still said "Unsaved changes" after saving.

### Fixed
- Save (and Ctrl+S / Cmd+S): the badge by the card name says **Saved** again after saving, instead of still showing
  **Unsaved changes**; the edit history marks the saved step again too (broken in v1.2.0).

## v1.2.1 — 2026-12-01

Fixes for the progress shown at the bottom right: it no longer covers the buttons of open windows, and printing with re-render shows one bar.

### Fixed
- Print with **Re-render them before printing**: when only the print's cards need re-rendering, its progress is one bar
  at the bottom right (the re-render is its first step). A background re-render of other cards that is going on keeps
  its own bar next to the print's.
- Progress at the bottom right no longer covers buttons of the Card library, Print and other windows: while one is
  open, each job shows as a one-line row (with **Show**) below the window's edge, and the full progress comes back when
  the window closes. The update note waits until no window is open.

## v1.2.0 — 2026-12-01

- **Print cards**: real-size A4 print sheets (PDF) at full resolution, with gap, copies, crop marks and print order.
- **Re-render after updates**: cards made with an older version can be re-rendered in the background, with a summary of what changed.
- **What's new**: the changelog in the app, from the settings menu.
- **Database**: look into saved cards and art with SQL queries, from the settings menu.

Plus a progress dock at the bottom right, the app version in the settings menu, and a cleaner preview when opening a card.

### Added
- **Print** in the top bar (and **Print** for the selected cards in the Card library): pick saved cards and get a PDF
  of A4 pages with them at their real size (63.5 × 88.9 mm) and full resolution (~800 DPI). The cards can be filtered
  by text and by **Set**. Options: a gap between cards (0–10 mm; edge to edge fits 9 per page, wider gaps 6), copies
  of each card and crop marks, with a preview of every page (scrolling). The list of selected cards on the right sets
  the print order: drag a card to move it (or Alt+↑/↓). Its progress (cards done, about how long is left) shows at the
  bottom right. Print the PDF at 100% / Actual size.
- Re-render after updates: every saved card remembers the version that rendered it. When an update changes how cards
  are drawn, the app says what changed and offers to re-render the older cards in the background (progress at the
  bottom right, with **Stop**; your own previews and saves go first). Settings menu: **Re-render cards after updates**
  does it without asking, and **Re-render old cards** does it any time. **Print** and the ZIP downloads say when some
  of the cards are older renders: the print window has **Re-render them before printing** (on by default, remembered;
  they are re-rendered when you click **Download PDF**), and a ZIP download asks whether to **Re-render first** or
  **Download as they are**. Opening such a card in the editor updates its saved image by itself once the preview has
  rendered (as long as it has no unsaved changes; nothing to click, and it doesn't count as an edit). In the Card
  library's table view, such cards carry a small tag with the version that rendered them. Cards waiting to be
  re-rendered form a queue: the ones you print or download go to the front, even while a background re-render runs.
- Settings menu: **Database** opens a window for SQL queries on the saved cards and art library, with example
  queries, a results table (click a value to see all of it; card data shows as readable JSON) and **Copy results** for
  a spreadsheet. It only reads, unless **Allow changes** is on; then every change is confirmed first.
- Progress of long jobs (print sheets, re-rendering) and the update note stack at the bottom right, over any open
  window. **Hide** turns a job's progress into a small row (what it is and how far along) with **Show** to bring it
  back; the job carries on either way.
- Settings menu: **What's new** shows the changelog, version by version, with your version marked and a menu to jump
  to any version.
- Settings menu: the app version is shown at the bottom. If the app was updated while a browser tab stayed open, a
  note offers to reload it.

### Fixed
- Editor: opening a card no longer shows the previous card's image while the new one renders. A saved card shows its
  saved image until the fresh render is in; a new card, a token or an imported card image starts from a blank card.
  A spinner over the preview says so ("Rendering the preview…") and also shows while a slow
  render is under way.

## v1.1.0 — 2026-11-30

- **Edit history**: step back and forward through every change to a card (Ctrl+Z / Ctrl+Shift+Z).
- **Mana symbols**: click to add symbols to the mana cost, and an **All symbols** picker for the cost and rules text.
- **Holo stamp with design** for rare and mythic cards.
- **Sort** the Card library and Art library, and download set symbols as a ZIP.
- **Tips and a short tour** for new users.
- A badge by the card name shows whether the card is saved.

Plus clearer buttons and labels, smoother library windows and table view, and fixes for set symbols, subtype suggestions and sidebar alignment.

### Added
- Mana cost: a row of common mana symbols under the field; click one to add it to the cost. The symbols under the
  rules text (and the **Text codes** list) now go only into the rules or flavor text, never the mana cost.
- Mana cost and rules text: **All symbols** next to the symbol row shows every symbol, grouped: colors and snow,
  generic 0–20 / X / Y / Z / ∞, hybrid, 2-or-color, colorless-or-color, Phyrexian, hybrid Phyrexian, and for the rules
  text also tap/untap, energy, chaos, planeswalker and loyalty (+0 … −9).
- Editor: **Edit history** button in the top bar lists every change to the card you're editing (quick typing in one
  field counts as one step); click a step to go back to it, and later steps stay there to go forward to until your next
  edit. Ctrl+Z / Ctrl+Shift+Z step back and forward outside text fields. The history starts over when another card is
  opened. A small count on the button shows how many steps there are, and a green **Saved** tag marks the step that
  is the card as saved in the card library.
- Flavor text: its own **Text codes…** button under the field; codes picked from it go into the flavor text, and codes
  picked from the one under the rules text (and the symbols there) go into the rules text.
- Settings (gear) menu: **Random values for new cards** (on by default). Off: a new card starts blank. The choice is
  kept. After **New card** with random values, a one-time tip says where to turn them off, with **Turn off now**.
- Card library, Art library and the other library windows: clicking outside the window closes it, like Esc.
- Tips for new users: on first launch a welcome offers a one-minute **tour** of the editor, and the first time you meet
  a feature (table view, Art library, set symbols, batch import, selecting cards, edit history, holo stamp, comparing with
  the original) a short tip points at it, once. Settings menu: **Show tips**, **Take the tour**, **Show all tips again**.
- Card library, table view: the select checkbox and the open (eye) button stay at the left edge while the table
  scrolls sideways, and **New card** sits above the column headers, where it stays while the rows scroll.
  **Columns**: **Hide all** hides every column except the name, which can't be hidden.
- Collector info: **Holo stamp** (rare and mythic cards) — **Blank** (as before) or **With design**, the foil pattern in
  the oval under the text box. Also in the Card library table (a **Holo stamp** column), bulk **Edit** and CSV
  export/import (`holo stamp`: blank or design). The field keeps its place for other rarities, so nothing moves.
- Set symbol picker: **Download set** on each set and a download button on each design (shown on hover) save the
  symbols in every rarity as a ZIP, named so the ZIP can be uploaded again as a set. The **Use default** tile downloads
  the default symbol (the star, in all five rarity colors).
- Card library (grid view) and Art library: a **Sort** menu. Cards: last edited, oldest edit, name, mana cost, type,
  frame, rarity, collector number, set or artist (the same order as the table's column headers). Art: recently added,
  oldest, name, largest or smallest, and **Most similar** when choosing art for a card opened from an image. Kept for
  next time.

### Changed
- Buttons that rename, download, export or import now show an icon before their label (**Download PNG**,
  **Import card image**, **Export CSV** / **Import CSV**, the library downloads, **Rename** in the art viewer).
- Top bar: the green **+** is now a **New card** button.
- Top bar: the **⋯** menu button is now a gear (settings and more).
- Top bar: a colored badge by the card name shows whether the card is saved: **Saved** (green), **Unsaved changes** or
  **Not saved** (amber), **New card** (grey). While there is something to save, **Save** is outlined with a dot.
- **Recreate from image** is now **Import card image** (the batch window: **Import card images**).
- Buttons **Edit** (selected cards), **Add art**, **Import card image**, **Import CSV**, **Upload set** and
  **Choose images or ZIP** no longer end in "…".
- Card library: grid and table view open at the same size, so switching between them no longer resizes the window.
  The Art library opens at that size too.
- The saved cards window is now titled **Card library**, and messages about saving say "card library" (art messages say
  "art library").

### Removed
- **Clear fields** (reset every field to its default). Start a blank card with **New card** instead (turn off
  **Random values for new cards** in the settings menu).

### Fixed
- Type line: the subtype suggestions scroll with the arrow keys. The list is the Studio's own now: typing filters it
  (matches at the start first), arrows move the highlight, Enter or a click adds the subtype, Esc closes it.
- Set symbol picker, **Upload set**: the **Set name** field and the **Choose images or ZIP** button line up.
- Set symbols: the ready-made designs now have a purple special variant, like the default star; special cards no
  longer show the mythic one. Uploaded sets can add `<design>-special` (or `-s`) images; without one, special uses
  mythic.
- Card library, table view: the column headers stay at the top while the rows scroll.
- Set symbol: the default symbol's preview shows the four-pointed star the card actually uses, in the card's rarity
  colors (the picker shows all four rarities), instead of a five-pointed ★.
- Card library and Art library: while selecting, the bar with the count and the **Edit** / **Download** / **Delete** buttons
  stays at the top of the window when the list is scrolled.
- Token frame: with **Full art**, the **Token frame** and **Text box** dropdowns line up in the sidebar.

## v1.0.11 — 2026-11-29

### Fixed
- Land frames: a basic land name (Plains, Island, Swamp, Mountain, Forest) in the flavor text no longer adds that
  color to the frame. Only the rules text and type line count.

## v1.0.10 — 2026-11-29

### Added
- Turkish letters on cards: ğ ş İ Ğ Ş are drawn in every card font (rules, flavor, name, type line, artist, collector
  line). Before, they were blank in the rules and flavor text and came from a different font elsewhere.
- Text codes: **Copy all** copies the whole reference (symbols, codes, tips, example) as text.

## v1.0.9 — 2026-11-29

No changes to the app since v1.0.6. Builds v1.0.6–v1.0.8 were not published: the API test was unreliable on the
Windows CI runner.

## v1.0.8 — 2026-11-29

No changes to the app since v1.0.6. The v1.0.6 and v1.0.7 builds were not published: a test's cleanup failed on the
Windows CI runner.

## v1.0.7 — 2026-11-29

No changes to the app since v1.0.6, whose build was not published (a CI test failure on Windows, now fixed).

## v1.0.6 — 2026-11-29

### Removed
- The JSON files store (`--store files` / `STORE=files`) and `npm run migrate-store`: cards and the art library are
  always kept in `studio.db` (SQLite). Workspaces that still have only `cards/*.json` and `art-library.json` must be
  opened with v1.0.5 first, which imports them into `studio.db`.

## v1.0.5 — 2026-11-29

First version published on GitHub Releases (the v1.0.4 build was never published). No changes to the app since v1.0.4.

## v1.0.4 — 2026-11-29

First GitHub release: Card Studio for Windows as a portable zip (extract and run `Card Studio.exe`, no installer).

### Added
- Card Studio: create Magic cards with a live preview — frame, name, mana cost, type, rules and flavor text, P/T,
  art, collector info and set symbol. **+** starts a card with random values; tokens are supported.
- Recreate from image: drop a card image (or a whole batch) and its text is read with OCR (built-in Windows OCR on
  Windows), the form is filled and the re-render is shown next to the original.
- Art library: upload the original art; opened cards are matched to their art automatically and placed where it sits
  on the card.
- Set symbols, with rarity variants, from a bundled collection or your own uploads.
- Card table and gallery views with multi-select and inline edits.
- Text codes help: every symbol and text code (italics, colors, centering, bullets, …) with click-to-insert.

### Fixed
- Czech letters such as "ř" render correctly in card text.
