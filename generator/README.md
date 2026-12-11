# MTG card generator / extractor (Card Conjurer, local)

Drives a local Card Conjurer in headless Chrome: `../cardconjurer-compact` if present, else the full `../cardconjurer`
(a git submodule: `git submodule update --init` after cloning), or the folder in `CC_ROOT`.
Requires Google Chrome and Node 22.13+ (24 recommended, see `.node-version`).

```
npm install            # on macOS also builds bin/ocr (Apple Vision OCR helper)
```

| | macOS | Windows / Linux |
|---|---|---|
| render, generate, examples, Card Studio | ✓ (GPU via Metal) | ✓ (Windows: GPU via Direct3D 11; Linux: software, ~2 s/card) |
| extract (text from card images) | ✓ Apple Vision, needs Xcode CLT (`swiftc`) | Windows ✓ built-in Windows OCR (`tools/ocr.ps1`, English OCR language needed, see Desktop app); Linux: Tesseract (less accurate) |

On other systems `npm install` skips the OCR helper; on macOS without `swiftc` it warns and continues
(`npm run build:ocr` retries and fails loudly).

## Card Studio (web UI)
```
npm run studio          # or: node server/main.js [--port 4300] [--jobs 2] [--workspace dir]
npm run dev             # same, restarts when server code changes (server/, src/); for UI changes just reload the page
npm run db -- help      # look into / change studio.db: cards, art, raw SQL (dev tool; WORKSPACE=dir or --workspace dir)
                        #  ->  http://127.0.0.1:4300
```
- **Create** a card: frame (regular/borderless), name, mana cost, type, rules, flavor, P/T, art, collector info
  and set symbol. The preview re-renders as you type (~0.3–0.4 s); symbol buttons insert `{W}`, `{T}`, … at the cursor.
  **Text codes…** (after the symbols, or **Text codes** in the settings (gear) menu) lists every symbol and text code (italics, colors, centering,
  bullets with hanging indent, …) and what the Studio does to the text by itself; click a code to insert it,
  or **Copy all** to copy the whole reference as text (Markdown).
- **New card** starts a new card with random values (name, cost, type, rules text, P/T), or blank with **Random values for new cards** turned off in the settings (gear) menu.
- **Import card image** (or drop a card image on the preview; images dropped on the button itself go to the batch): reads the text with OCR, fills the form, uses the
  art cropped from the card and shows the original next to the re-render. Recognition warnings appear under the card.
- **Art library** (header button, or "Choose from art library…" in the Art panel): upload the original art your
  cards were made from — many at once, by drag & drop. Identical files are stored once. When a card image is opened,
  the library is searched for its art (fast visual ranking of every image, then an exact scale/offset match on the
  best few, or on files named like the card) and the match is used automatically, placed where it sits on the card.
  With no match the card has no art (the crop cut from the card image is still available, but on full-art cards it
  contains text boxes); add the art to the library and the open card is paired right away. The dialog sorts the
  library by similarity to the open card, and clicking an image uses it.
- **Art**: drop the full-resolution art on the art box (it is added to the art library too). For an opened card it is placed where the art sits on the
  original ("Match original card"; edges it doesn't cover are filled from the original), or "Fit to art window".
  The art box says whether the image is big enough for print quality.
- **Scale & position**: 100% fits the art to the frame's art window (the whole card on borderless); the slider /
  % field zooms around the window's center, Offset X/Y move it in card pixels (2010×2814). Or drag the art on the
  preview, and pinch / ⌘-scroll on it to zoom. Uncovered edges are reported (filled from the original card when
  the art is matched to one). Reset returns to 100% with no offset.
- **Table** in Cards (next to Grid): every saved card as a row of data, no images: name, mana, type, rules text, flavor,
  P/T, frame, collector fields, Own symbol, art status, last change. Click a cell to edit it; Enter or leaving the cell saves
  that card at once, and its image is re-rendered in the background (Shift+Enter: new line in rules and flavor, Esc: undo). Each Set code cell has the Set symbol slot on its left, and the Own symbol cell is the editor's control: picking
  Choose, Upload or Use default in its menu saves the card at once, like a cell. Click a header to sort; the filter box
  searches all text (it also filters the Grid). Row checkboxes (Shift-click for a range) feed the same Edit… / Download /
  Delete bar; the eye icon next to the checkbox opens a card in the editor. **Columns** picks which columns the table shows.
  **Export CSV** downloads every card's data (id, name, mana, type, rules, flavor, P/T, frame, rarity, number, set,
  language, artist, year, note, copyright) for a spreadsheet. **Import CSV** reads such a file back (comma, semicolon or
  tab separated) and shows what would change before anything is written. Rows pair with saved cards by the `id` column
  when present, otherwise by name (case-insensitive); names shared by several cards are skipped as ambiguous, and names
  with no card are listed as not found. Paired cards get the file's values for the columns in the file (other fields
  stay; an empty cell empties a field, except frame and rarity): they are saved at once and re-rendered in the background. The view (Grid or Table) and the columns are saved in
  `workspace/settings.json`, so they stay the same after restarting the Studio or the desktop app.
- **Start**: the app opens on the card library. Its first tile, **New card**, starts a blank card; a card left
  unsaved in the editor shows as a second tile to continue it. (In the table view these are buttons above the rows.)
  Close the library to go to the editor as it was.
- **Art library** from the top bar is for browsing: clicking art opens it full size with its size, date and the cards
  that use it, and **Rename**, **Download**, **Use on current card** and **Delete** (← / → step through the art shown).
  Renaming also updates the name on cards that use the art (nothing is re-rendered). **Choose from art library…** in the
  editor is for picking: clicking art puts it on the card; the eye on each art shows it first.
- **Art search** (Art library, also when choosing art for a card): type words to filter the art; each word must
  appear in the art's name or in the name of a card that uses it ("zlatan" finds Zlatan's art whatever its file is
  called). Esc clears it; Select all selects the art shown. Each art item also shows which card uses it.
- **Text size** (under Flavor text): the size of the rules and flavor text, 60–140% of normal; text that doesn't fit
  the box is still shrunk to fit. Bulk edit can set it for many cards.
- **Pause** (the button next to the render time): stops re-rendering the preview while you edit; the card shows a
  "Rendering paused" overlay. **Resume** (or the button again) renders the latest version. Download PNG while paused
  renders the current card first. The preview always starts live.
- **Tips**: on first launch the Studio offers a one-minute **tour** of the editor, and the first time you meet a
  feature (table view, art library, set symbols, batch import, bulk edit, edit history, holo stamp…) a short tip points
  at it, once. The settings menu has **Show tips**, **Take the tour** and **Show all tips again**.
- **Settings (gear) menu** (top right):
  - **Export everything**: one ZIP with the settings, every card and art library record (JSON), the uploaded images and
    the rendered cards (`manifest.json` inside describes the layout).
  - **Export settings / Import settings…**: preferences, table columns and your custom card types and subtypes as a
    JSON file (`workspace/settings.json`), to move them to another computer.
  - **Download logs**: the log files and a `diagnostics.json` (app, OS and Node/Electron versions, store, OCR, card
    and art counts) as a ZIP. The desktop app also has Help → Download Logs… / Show Logs Folder.
- **Logs**: the Studio writes everything it logs to `workspace/logs/studio-YYYY-MM-DD.log` (kept 14 days;
  `LOG_FILE_LEVEL=debug` for more detail), including server errors with their stack, crashes, and errors from the web
  page (page errors, failed requests).
- **Unlink from original** (above the preview, on cards opened from a card image): the card stops using the original
  image (no side-by-side view, no art matched to it) and is saved as a card of its own. The art stays exactly where it
  was: its placement becomes a zoom/offset on the plain fit, and edges the original filled in are kept as part of a new
  art image. Save afterwards; the card keeps its id, so no duplicate is made.
- **Type line**: pick supertypes (Legendary, Basic, Snow, World) and card types as chips, and add subtypes as tags
  with suggestions for the chosen types (plus every subtype already used on your saved cards, such as Zesty). Anything
  typed is accepted: **+ Custom…** adds your own card type, and a subtype that isn't in the list is remembered; both are
  kept in `workspace/settings.json` and offered again (× on a custom chip removes it from the list). **Edit as text**
  switches to the plain type line field. The card keeps the type line as text, so OCR results, the table and CSV work as before.
- **Tokens**: the **Token** frame (next to Regular / Borderless) is the modern bordered token: tall art, the name in
  a centered banner, "Token" in the type line, a short rules box. Tokens have no mana cost, so **Token color** picks the
  frame color (Auto takes it from the type line: artifact → grey, land → land frame). When a card's rules text creates
  tokens ("create a 1/1 green Zesty Human creature token with lifelink", "a Treasure token"), a **Make token** button
  appears under the rules text for each one: it starts a token card with the name, type, P/T, color and abilities
  filled in, and the set, language, year and set symbol of the card it came from.
- **P/T box**: on creatures the rules text never runs under the power/toughness box. Text that ends before the box
  keeps the whole text box; when a line would reach into it, the text is fitted above the box (slightly smaller).
- **Name and mana cost**: the name is fitted into the space left of the mana cost (as on printed cards, the cost never
  moves or shrinks); a long name is shrunk to fit. Below 75% of its normal size the editor shows a note, and batch
  uploads list it with the card's warnings, so you can pick a shorter name.
- **Own symbol** (Collector info, beside the Set code; for this card only): its menu's **Choose** picks a ready-made design from `set-symbols/` (19 Zesty designs
  and 6 Studio designs drawn from the app itself); a card keeps the design and is drawn in the variant of its own rarity (common, uncommon, rare, mythic,
  special; an uploaded design without a special variant uses its mythic one), so changing the rarity changes the symbol's color. **Upload** uses your own image as it
  is; **Use default** goes back to the default symbol (the star, or the one picked under **Default symbol…** in the
  settings menu). Bulk edit has the same control and choices, for every selected card; its menu also says how many of them are
  in sets with an Assigned symbol. The Table view in Cards has the same control in its Own symbol column, for each card. The slot on the left of the Set code box (in the editor, in bulk edit and in the Table's Set code cells, for the typed
  code; in Cards, inside the Set dropdown's box, for the picked set) assigns a symbol to the whole set: every card of the set shows it, tokens included, and the
  card's Own symbol is locked (dimmed, with a lock; its menu says why) until the assignment is removed. Cards whose image then shows an old symbol are
  re-rendered in the background. To add a set of designs, put
  `<design>-common|uncommon|rare|mythic|special.svg` files in `set-symbols/<set>/` (optional `options.json` for titles);
  `node tools/make-zesty-symbols.js` and `node tools/make-studio-symbols.js` regenerate the shipped ones (shared drawing
  style in `tools/set-symbols-lib.js`).
- **Select** in Cards: tick cards to download them as a ZIP, delete them, or **Edit…** them together: set code, set
  symbol, border style, rarity, language, artist, year, note, copyright, and numbering as a series (start, digits, in the
  order selected / by name / as listed). Only ticked fields change; the cards are saved at once and re-rendered in the background (the
  card library tags them **Re-rendering…** until their new image is in). **Select** in the Art library: tick art to
  **Download** it (one piece as its original file, several as a ZIP, under the names they were added with) or delete it;
  if any card uses art being deleted, a confirmation lists those cards (they keep their art, it just leaves the library).
- **Save** (⌘S) keeps the card in the card library; **Download PNG** saves the 2010×2814 render.
- **Batch**: select or drop several card images at once with **Import card image** and the Studio processes dozens of cards in one go. Each image is
  read, paired with art from the art library, re-rendered and saved to Cards, three at a time (~2.5 s per card).
  The list shows each card's progress, whether art was paired and any recognition warnings; click a card's
  **n warnings** badge to list them (with **Open card**). Click a card to open it in the editor. While a batch exists a **Batch n/N** chip in the header reopens the list. **Pair missing art** looks again for cards without art (add their originals to the art library first),
  **Retry failed** re-runs failed cards, and **Download ZIP** saves every PNG in the batch. **Cards → Download all (ZIP)**
  exports the whole library.
- **Bulk art**: select or drop dozens of art files in the Art library. They are added three at a time with per-file
  progress (exact duplicates are reported as "already in library"). Then every saved card that was opened from a card
  image and still has no art, plus the card in the editor, is matched against the library and re-rendered with its art
  placed where it sits on the card. The list shows which art each card got. So you can process a batch of card images
  first and add their art afterwards, in any order.

Runs only on this machine (bound to 127.0.0.1). Uploads and saved cards live in `workspace/` (git-ignored;
`WORKSPACE=dir` or `--workspace dir` uses another folder); the current card is also kept in the browser between visits.

**Storage.** Card and art-library records are in `workspace/studio.db` (SQLite, built-in `node:sqlite`); images
(uploads, renders, thumbnails) are plain files in the workspace.

**Compact Card Conjurer.** The full Card Conjurer checkout is ~8 GB (5.6 GB of it git history). `npm run compact-cc`
copies only what the generator uses into `../cardconjurer-compact` (~72 MB): the creator page and scripts, fonts, mana
symbols, and the M15 regular and borderless frame images (every color, crowns, P/T, holo stamps). It is used
automatically once built, so a server deployment needs only that folder. Re-run it after updating Card Conjurer; after
adding a template, add its frame folders to `tools/compact-cardconjurer.js`. `CC_ROOT=../cardconjurer` forces the
full checkout.

**Card pack.** The built-in renderer (`CARD_RENDERER=skia`, or `--renderer skia` on the CLIs; in progress, see issue
#22: it draws the regular template so far) draws from `card-pack/` only, never from Card Conjurer, and needs no browser.
`npm run build:card-pack` builds the pack from the Card Conjurer folder (`CC_ROOT`, or `--from dir`): the frames and
masks the templates can pick (found by walking the frame picking in `src/domain/card-layout.js`), the corner cutout, every mana symbol and
the card fonts (and those the text help offers for `{font…}`), recompressed losslessly (WebP), ~52 MB. It prints the pack's size against Card Conjurer's. Re-run it
after changing frame picking or the templates; `test/card-pack.test.js` fails until the pack has every frame.

## Desktop app (macOS and Windows)
The Card Studio also ships as a desktop app (Electron). It is the same UI, API, services and data; the difference is
that Electron's own Chromium renders the cards in hidden windows, so users need neither Google Chrome nor Node.

```
npm run desktop          # run from source (WORKSPACE=dir to use another workspace)
npm run desktop:dev      # same, restarts the app when its code changes (desktop/, server/, src/); UI changes: View → Reload
npm run desktop:smoke    # render one card with Electron, read it back with OCR (also: --cards cards.json --out dir)
npm run dist:mac         # dist/Card-Studio-<version>-mac-arm64.dmg and -mac-x64.dmg   (on a Mac)
npm run dist:win         # dist/Card-Studio-<version>-win-x64-setup.exe                (on a Mac or Windows)
```
Building needs `../cardconjurer-compact` (`npm run compact-cc`); it is bundled into the app (~72 MB) together with the OCR
helper. Installers are ~180-200 MB. The GitHub workflow `.github/workflows/desktop.yml` tests on Windows and builds
the portable zip (macOS is paused); run it manually, or push a `v*` tag to also publish a GitHub release with the zip.

- **Workspace**: `~/Library/Application Support/Card Studio/workspace` (macOS), `%APPDATA%\Card Studio\workspace`
  (Windows). *File → Show Workspace Folder* opens it. Records are kept in SQLite.
- **OCR**: Apple Vision on macOS (universal `bin/ocr`, Apple Silicon and Intel). On Windows the OCR built into
  Windows 10/11 through Windows PowerShell; it needs the English OCR language, which non-English Windows may lack.
  Install it once in an administrator PowerShell:
  `Add-WindowsCapability -Online -Name "Language.OCR~~~en-US~0.0.1.0"`. Without it the app uses the system language's
  OCR and says so in its log. Windows OCR has no language correction, so check results more carefully.
- **OCR fallback (Tesseract)**: when the platform OCR is missing or can't start, extraction uses Tesseract
  (tesseract.js, WebAssembly inside the app, English model bundled, offline) and logs why. It reads only the card's
  text areas (name, type line, rules, P/T, footer). Less accurate: 58/60 fields on the generated test cards
  (Apple Vision 60/60), noticeably worse on photos/scans and custom frames, so review the results.
  `OCR_ENGINE=auto` (default) | `native` (platform OCR only, fail instead of falling back) | `tesseract`.
  Startup logs name the engine (`ocr=vision|windows|tesseract`). If the platform helper stops, its own error
  message is shown (the desktop app has no console).
- **Unsigned builds** (private distribution, no Apple or Windows certificates):
  - macOS: the app is signed ad-hoc only. On first launch right-click the app → *Open* → *Open*, or run
    `xattr -cr "/Applications/Card Studio.app"`. To sign properly, set a Developer ID in `electron-builder.yml`
    (`mac.identity`), drop the `afterPack` hook, and notarize.
  - Windows: SmartScreen shows "Windows protected your PC": *More info* → *Run anyway*.
  - Windows with **Smart App Control** blocks unsigned apps with no override. Try the portable build
    (`npm run dist:win-portable` → `dist/Card-Studio-<version>-win-x64-portable.zip`; unblock the zip in its Properties,
    extract, run `Card Studio.exe`): every executable in it is byte-identical to the official Electron and sharp
    releases. These are unsigned too, so it only runs if Microsoft's reputation service already knows those files
    (untested). `npm run verify:win-portable` lists the signed/unsigned files. The dependable fix is a certificate
    from a CA in Microsoft's Trusted Root Program, or Azure Artifact Signing (organizations; individuals only in the
    US/Canada). Self-signed certificates don't satisfy Smart App Control.
- **Keep it private**: the app bundles Card Conjurer (no license file) and its frame images, which are Wizards of the
  Coast artwork. Don't publish the installers.
- **Icons**: `npm run icons` regenerates `desktop/icons/` from the SVG in `tools/make-icons.js`.

## Architecture
Endpoints → services → data, with pure domain rules and the rendering/OCR engines underneath; records in JSON files or
SQLite, images as files. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for layers, rules, the data interfaces,
configuration, logging (`LOG_LEVEL`, `LOG_FORMAT=json`) and how to add endpoints, services or another database.
`npm test` runs the test suite.

## 1. Generate random sample cards
```
node cli/generate.js [count] [outDir] [seed] [--template regular|borderless] [--jobs N]   # -> outDir/*.png + cards.json
```

## 2. Extract text from card images
```
node cli/extract.js <imagesDir|image...> [--out results.json] [--crops dir] [--jobs N] [--debug] [--profile]
```
For each image (PNG/JPG/WebP…, any resolution, card aspect ratio, M15-style frame) it writes to `results.json`:
`name`, `mana` (e.g. `{2}{W}`), `type`, `oracle` (rules, one ability per line), `flavor`,
`rules` (Card Conjurer syntax: oracle + `{flavor}` + flavor), `pt`, `template` (`regular` or `borderless`, detected
from the source's border), `artCrop` (art cut from the source), `warnings`.

- Text: Apple Vision OCR. Mana symbols (title and inline, e.g. `{T}`, `Ward {2}`): template matching against
  Card Conjurer's own symbol SVGs. Paragraphs come from line spacing + text cues.
- Flavor text is recognised by italics (measured glyph slant): trailing paragraphs that start in italics,
  plus attribution lines starting with "—". Italic reminder text `(…)` and ability words (`Landfall —`)
  are not flavor. Card Conjurer's flavor divider bar is used as a second signal.
- Cards with `warnings` should be reviewed. You can edit `results.json` by hand before rendering.

## 3. Re-render in high quality with full-resolution art
```
node cli/render.js results.json [--art <dir>] [--out <dir>] [--template regular|borderless] [--no-fallback] [--jobs N] [--autofit]
```
Art pairing (first match wins; names compared case-insensitively ignoring spaces/punctuation):
1. `"art": "path/to/file.png"` on the card in results.json
2. art file named like the source image: `01-Ember_Drake.png` → `art/01-Ember_Drake.jpg`
3. same without the leading number: `art/Ember_Drake.webp`
4. art named after the card: `art/ember drake.png`
5. fallback: the low-res art crop from the source image (warns), or blank with `--no-fallback`

Output is 2010×2814 PNG plus `rendered.json` listing which art each card used. Art smaller than the
1704×1246 art window is flagged as upscaled. Unpaired art files are listed at the end.

### Art position
Hi-res art is placed exactly where it sits on the source card: `src/engines/place-art.js` finds the scale and offset
by matching the art against an art-only area of the source image (~1 s per card) and saves them as
`artPlacement` (`x`, `y` = top-left as card fractions, `scale` = card px per art px, `score` = match quality)
in `rendered.json`. Copy `artPlacement` onto a card in results.json to fix or hand-tune it. If the art file is
cropped tighter than on the source, the uncovered strip of the art window is filled from the source card
(noted in the log), so nothing shifts. With no source image, a poor match (score < 0.6) or `--autofit`, the art
is fitted to the frame's art window as before.

### Footer, set symbol, holo stamp
Every card gets the collector footer and a set symbol (`--no-footer` turns both off):
```
R 0042   CUSTOM CARD                                  © 2026
MTGCS • EN ￮ JJ
```
- Fields come from the card's `footer` in results.json (`rarity`, `number`, `set`, `language`, `artist`, `year`,
  `note`, `copyright`). `extract.js` reads them from the source footer. Small-caps artist names are often misread;
  a warning says so. Edit results.json to fix them.
- Flags override them for all cards: `--set CODE --rarity C|U|R|M|S --year YYYY --language EN --artist NAME
  --note TEXT --copyright TEXT`. `--number auto` numbers cards without a number 0001, 0002…
  Missing fields default to the current year, `EN` and rarity `C`.
- Set symbol: the card's `"setSymbol": "path.png"`, else `--set-symbol <image>`, else a built-in star colored by
  rarity (black, silver, gold, orange-red, purple).
- Rare and mythic cards get the holo stamp: a frame-colored tab under the text box with an oval that is blank or, with
  **Holo stamp: With design** (Collector info), filled with the foil pattern.

## Frame templates
| template | look | art window |
|---|---|---|
| `regular` (default) | M15 frame with black border | 1704×1246 |
| `borderless` | full-art: art fills the card behind translucent title/type/text boxes | 2010×2596 |

Card Conjurer's autoFrame picks the color from the mana cost and type: W/U/B/R/G, gold (3+ colors), split
pinlines for two-color and hybrid, artifact, colorless and land. Legendary cards get a crown (floating crown on
borderless). `render.js` uses each card's `template` field unless `--template` is given.
Portrait art suits `borderless`.

Rules text is set like printed cards rather than Card Conjurer's defaults: text area, maximum size, leading and the
paragraph and flavor-divider gaps were tuned against scans of real M15 cards rendered with the same text (same line
breaks, line widths within ~10 px, positions within ~6 px). See `RULES_INSET` in `src/domain/card-layout.js`. Reminder text
`(…)` and ability words (`Landfall — …`) are italicized automatically unless the text already has `{i}` tags.

`node cli/examples.js <art> [--template borderless] [--out dir] [--jobs N] [--renderer NAME]` renders every color as a regular and a legendary
card (some with flavor text, all with footers; rarities cycle C/U/R/M), plus `contact-sheet.png`.
See `examples/borderless/` and `examples/regular/`.

## Speed
Measured on a 10-core Apple Silicon Mac:

| | per card | 100 cards |
|---|---|---|
| generate / render (`--jobs 4`, default) | 0.3 s single job | ~11 s |
| extract (`--jobs` = cores − 2, default) | ~1.2 s single job | ~18 s |

- Rendering uses the GPU through Metal on macOS (`--use-angle=metal`) and Direct3D 11 on Windows (`--use-angle=d3d11`,
  untested); headless Chrome's default software
  canvas takes ~2 s per card. Override Chrome flags with `CC_CHROME_ARGS` (`CC_CHROME_ARGS=" "` = Chrome defaults).
  Card Conjurer's per-image redraws are suppressed while frames load, so each card is drawn once.
- Extraction runs cards in worker threads, each with one long-running Vision OCR process (`bin/ocr --serve`).
  Mana symbols are matched only where a cheap disc check (rim colour vs surroundings) passes.
- `--jobs 1` runs everything sequentially; `extract.js --profile` prints per-phase timings.

## Accuracy check
`node cli/eval.js <truth cards.json> <results.json>` compares extraction with `cli/generate.js` ground truth.
Generated images are not committed; the seed makes them reproducible:
```
node cli/generate.js 12 ./testdata 2024
node cli/extract.js testdata --out testdata/results.json
node cli/eval.js testdata/cards.json testdata/results.json   # 12/12 on every field

node tools/italic-fixtures.js testdata-italic             # flavor/italic edge cases (ability words, reminder text…)
node cli/extract.js testdata-italic --out testdata-italic/results.json
node cli/eval.js testdata-italic/cards.json testdata-italic/results.json
```
`node tools/imgdiff.js <dirA> <dirB>` pixel-compares two render runs.

## Renderer checks
`test/golden.test.js` (part of `npm test`) renders the golden card set and compares it with the committed baseline:
layout facts exactly, pixels within a tolerance, for every renderer (Card Conjurer only with Chrome; cards of templates
a renderer doesn't draw yet skip). `CARD_RENDERER=<name> npm test` checks one renderer, and runs the Studio's tests with it.
`node tools/golden.js` regenerates the baseline after a layout change that is meant (check the changed
`test/golden/refs/*.webp` by eye). `node tools/render-timing.js [--renderer NAME] [--art <image>]` prints cold-start and
per-card times; the baseline is in `docs/render-speed.md`.
