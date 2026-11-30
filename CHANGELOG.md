# Changelog

## Unreleased

### Added
- Mana cost: a row of mana symbols under the field ({W} {U} {B} {R} {G} {C} {X}, 1–7, Phyrexian and hybrid); click
  one to add it to the cost. The symbols under the rules text (and the **Text codes** list) now go only into the rules or
  flavor text, never the mana cost.
- Editor: **Edit history** button in the top bar lists every change to the card you're editing (quick typing in one
  field counts as one step); click a step to go back to it, and later steps stay there to go forward to until your next
  edit. Ctrl+Z / Ctrl+Shift+Z step back and forward outside text fields. The history starts over when another card is
  opened.

### Changed
- Buttons **Edit** (selected cards), **Add art** and **Recreate from image** no longer end in "…".
- Cards library: grid and table view open at the same size, so switching between them no longer resizes the window.

### Fixed
- Set symbol: the default symbol's preview shows the four-pointed star the card actually uses, in the card's rarity
  colors (the picker shows all four rarities), instead of a five-pointed ★.
- Cards and Art library: while selecting, the bar with the count and the **Edit** / **Download** / **Delete** buttons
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
