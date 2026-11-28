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
npm run studio          # or: node server/main.js [--port 4300] [--jobs 2] [--store sqlite|files] [--workspace dir]
                        #  ->  http://127.0.0.1:4300
```
- **Create** a card: frame (regular/borderless), name, mana cost, type, rules, flavor, P/T, art, collector info
  and set symbol. The preview re-renders as you type (~0.3–0.4 s); symbol buttons insert `{W}`, `{T}`, … at the cursor.
- **+** (green) starts a new card.
- **Upload cards** (or drop a card image on the preview): reads the text with OCR, fills the form, uses the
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
  P/T, frame, collector fields, art status, last change. Click a cell to edit it; Enter or leaving the cell saves and
  re-renders that card (Shift+Enter: new line in rules and flavor, Esc: undo). Click a header to sort; the filter box
  searches all text (it also filters the Grid). Row checkboxes (Shift-click for a range) feed the same Edit… / Download /
  Delete bar; the eye icon next to the checkbox opens a card in the editor. **Columns** picks which columns the table shows.
  **Export CSV** downloads every card's data (id, name, mana, type, rules, flavor, P/T, frame, rarity, number, set,
  language, artist, year, note, copyright) for a spreadsheet. **Import CSV…** reads such a file back (comma, semicolon or
  tab separated) and shows what would change before anything is written. Rows pair with saved cards by the `id` column
  when present, otherwise by name (case-insensitive); names shared by several cards are skipped as ambiguous, and names
  with no card are listed as not found. Paired cards get the file's values for the columns in the file (other fields
  stay; an empty cell empties a field, except frame and rarity), then are re-rendered. The view (Grid or Table) and the columns are saved in
  `workspace/settings.json`, so they stay the same after restarting the Studio or the desktop app.
- **Set symbol** (Collector info): **Choose symbol…** picks a ready-made design from `set-symbols/` (19 Zesty designs
  and 6 Studio designs drawn from the app itself); a card keeps the design and is drawn in the variant of its own rarity (common, uncommon, rare, mythic;
  special uses mythic), so changing the rarity changes the symbol's color. **Upload symbol…** uses your own image as it
  is; **Use default** goes back to the star. Bulk edit has the same choices. To add a set of designs, put
  `<design>-common|uncommon|rare|mythic.svg` files in `set-symbols/<set>/` (optional `options.json` for titles);
  `node tools/make-zesty-symbols.js` and `node tools/make-studio-symbols.js` regenerate the shipped ones (shared drawing
  style in `tools/set-symbols-lib.js`).
- **Select** in Cards: tick cards to download them as a ZIP, delete them, or **Edit…** them together: set code, set
  symbol, border style, rarity, language, artist, year, note, copyright, and numbering as a series (start, digits, in the
  order selected / by name / as listed). Only ticked fields change; each card is re-rendered. **Select** in the Art library: tick art to
  **Download** it (one piece as its original file, several as a ZIP, under the names they were added with) or delete it;
  if any card uses art being deleted, a confirmation lists those cards (they keep their art, it just leaves the library).
- **Save** (⌘S) keeps the card in the Library; **Download PNG** saves the 2010×2814 render.
- **Batch**: select or drop several card images at once with **Upload cards** and the Studio processes dozens of cards in one go. Each image is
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

**Storage.** Card and art-library records are kept by a store backend; images (uploads, renders, thumbnails) are plain
files in the workspace for every backend.
- `STORE=sqlite` (default): `workspace/studio.db` (built-in `node:sqlite`). When the Studio creates the database it
  imports any existing `cards/<id>.json` and `art-library.json` once; those files are left as they are.
- `STORE=files`: `cards/<id>.json` and `art-library.json`. `npm run migrate-store -- --from sqlite --to files` copies
  records back (safe to re-run, images are not touched).

**Compact Card Conjurer.** The full Card Conjurer checkout is ~8 GB (5.6 GB of it git history). `npm run compact-cc`
copies only what the generator uses into `../cardconjurer-compact` (~72 MB): the creator page and scripts, fonts, mana
symbols, and the M15 regular and borderless frame images (every color, crowns, P/T, holo stamps). It is used
automatically once built, so a server deployment needs only that folder. Re-run it after updating Card Conjurer; after
adding a template, add its frame folders to `tools/compact-cardconjurer.js`. `CC_ROOT=../cardconjurer` forces the
full checkout.

## Desktop app (macOS and Windows)
The Card Studio also ships as a desktop app (Electron). It is the same UI, API, services and data; the difference is
that Electron's own Chromium renders the cards in hidden windows, so users need neither Google Chrome nor Node.

```
npm run desktop          # run from source (WORKSPACE=dir to use another workspace)
npm run desktop:smoke    # render one card with Electron, read it back with OCR (also: --cards cards.json --out dir)
npm run dist:mac         # dist/Card-Studio-<version>-mac-arm64.dmg and -mac-x64.dmg   (on a Mac)
npm run dist:win         # dist/Card-Studio-<version>-win-x64-setup.exe                (on a Mac or Windows)
```
Building needs `../cardconjurer-compact` (`npm run compact-cc`); it is bundled into the app (~72 MB) together with the OCR
helper. Installers are ~180-200 MB. The GitHub workflow `.github/workflows/desktop.yml` builds and tests both platforms
(run it manually or push a `v*` tag); it fetches only the Card Conjurer files it needs.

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
configuration, logging (`LOG_LEVEL`, `LOG_FORMAT=json`) and how to add endpoints, services or a database backend.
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
- Rare and mythic cards get the holo stamp: a frame-colored tab under the text box with a plain gray oval.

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
breaks, line widths within ~10 px, positions within ~6 px). See `RULES_INSET` in `src/engines/cardconjurer.js`. Reminder text
`(…)` and ability words (`Landfall — …`) are italicized automatically unless the text already has `{i}` tags.

`node cli/examples.js <art> [--template borderless] [--out dir] [--jobs N]` renders every color as a regular and a legendary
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
