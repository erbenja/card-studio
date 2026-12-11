# Generator architecture

The generator renders Magic-style cards with a local copy of Card Conjurer, reads finished card images back with OCR,
and pairs them with their original full-resolution art. It has three front doors:

- **Card Studio**: a local web app (`server/` + `ui/`) for editing, batch-processing and saving cards.
- **Desktop app** (`desktop/`): the same Studio in an Electron window for macOS and Windows, rendering with
  Electron's own Chromium.
- **CLIs** (`cli/`): scripted generation, extraction, re-rendering, and evaluation.

Both use the same layers underneath.

The code is plain JavaScript ES modules: `"type": "module"` in `package.json`, `.js` files, `import`/`export` only
(no CommonJS, no build step). Node ≥ 22.13 (`.node-version` pins 24). Dependencies: `playwright` and `sharp`.

## Layers

```mermaid
flowchart TD
  UI["ui/ (browser or app window)"] -->|HTTP JSON / images| R
  DESK["desktop/main.js<br/>Electron"] -->|startStudio| APP
  MAIN["server/main.js"] -->|startStudio| APP
  subgraph server/
    APP[app.js] --> R[router.js] --> E["endpoints/*.js<br/>one handler per file"]
  end
  CLI["cli/*.js"] --> S
  E --> S["src/services/<br/>one responsibility each"]
  S --> D["src/domain/<br/>pure rules + data"]
  S --> RS["src/renderers/<br/>Renderer seam"]
  RS --> CC["cardconjurer/<br/>browsers/ playwright.js · electron.js"]
  CC --> D
  S --> G["src/engines/<br/>OCR, extraction, placement"]
  S --> DATA["src/data/<br/>repositories + blob stores"]
  DATA --> Q[("SQLite<br/>studio.db")]
  DATA --> B[("images<br/>plain files")]
```

| Layer | Folder | Does | Never |
|---|---|---|---|
| Entrypoints | `server/main.js`, `desktop/main.js`, `cli/*.js` | read config/flags, pick the renderer and OCR, build the object graph (`server/app.js` `startStudio`), print results | hold business rules |
| HTTP | `server/router.js`, `server/http.js` | match method + path, parse bodies, send JSON or bytes, map errors to status codes | know what a card is |
| Endpoints | `server/endpoints/*.js` | read the request, call **one** service method, return its result | touch files, engines or stores |
| Services | `src/services/*.js` | the application logic, one responsibility each | see `req`/`res`, know how records are stored |
| Domain | `src/domain/*.js` | pure functions and data: card record rules, templates, the real-card layout rules (`card-layout.js`), error types | do I/O |
| Renderers | `src/renderers/` | draw a card to PNG behind one seam (`index.js`): Card Conjurer in a browser page (the default), or the built-in Skia renderer | know about the Studio |
| Engines | `src/engines/*.js` | heavy algorithms: OCR, text extraction, art matching math | know about the Studio |
| Data | `src/data/` | persist records (repositories) and images (blob stores) | contain logic beyond storage |

Dependencies point downwards only. Services get their collaborators through the constructor (wired in
`src/services/index.js`), so each one can be tested or replaced on its own.

## Request flow (example: bulk edit)

```mermaid
sequenceDiagram
  participant UI
  participant Router as router.js
  participant EP as endpoints/cards.patch.js
  participant Cards as CardService
  participant Domain as domain/card.js
  participant Rerender as RerenderService
  participant Repo as CardRepository
  UI->>Router: POST /api/cards/:id/patch {footer:{set:"ABC"}}
  Router->>EP: handler({params, req, services})
  EP->>Cards: patch(id, body)
  Cards->>Repo: get(id)
  Cards->>Domain: applyPatch(card, patch)
  Cards->>Repo: put(id, card), markUnrendered(id)  (saved at once, not rendered: the image is now out of date)
  Cards->>Rerender: onUnrendered(id) → start([id])  (queued for the background re-render job)
  Cards-->>EP: {ok: true}
  EP-->>Router: value → JSON 200
```

An endpoint is a few lines:

```js
// server/endpoints/cards.patch.js
import { readJson } from '../http.js';
export default { method: 'POST', path: '/api/cards/:id/patch',
  handler: async ({ params, req, services }) => services.cards.patch(params.id, await readJson(req)) };
```

Handlers return plain values (sent as JSON) or `binary(data, type, headers)` / `file({data, type}, maxAge)`.
Errors thrown anywhere carry a `status` (`src/domain/errors.js`: `badRequest`, `notFound`, `unsupported`, …);
the router turns them into `{ error }` responses.

## Services

| Service | Responsibility |
|---|---|
| `UploadService` | accept uploaded images (type and decode check), store and serve them |
| `RenderService` | card record → PNG: text via the domain, art via `ArtPlacementService`, pixels via the renderer |
| `ArtPlacementService` | where art sits: found on the source card image (cached), fit to the window, user zoom/offset, edges filled from the source. Also used by `cli/render.js` |
| `CardService` | saved cards: save (render + record + PNG + thumbnail, Set code and Language in upper case, Remembered values), get, list, patch, delete, images |
| `RememberedValuesService` | Remembered values (`GLOSSARY.md`, `docs/adr/0001`): record a saved card's Set code, Language, Artist and Copyright; fill the lists once from saved cards |
| `ArtLibraryService` | the art library: add (dedupe by hash, thumbnail), list, remove |
| `ArtMatchingService` | which library art a card image shows: fast visual ranking, then exact verification |
| `PairingService` | pair art with an uploaded card image or a saved card, remember placements |
| `ExtractService` | uploaded card image → editable card (OCR text, art crop, library match) |
| `ExportService` | downloads: cards' PNGs or art library originals as a ZIP, one art original, with safe, unique names |
| `AssetService` | the web UI files and Card Conjurer's mana symbols |
| `StudioInfoService` | what the UI needs to know (templates, card size, OCR availability) |

## Data layer

`createStore(config)` in `src/data/index.js` opens the SQLite database that holds the records.
Everything else talks to these interfaces:

```
CardRepository   list() → [{id, card, updated}] newest first   get(id) → {card, updated} | null
                 put(id, card[, updated]) → updated            delete(id)
ArtRepository    list() newest first   get(id)   findByHash(hash)   add(item)   remove(id)
BlobStore        put(buf, ext) → key   write(key, buf)   read(key)   exists(key)   path(key)   delete(key)
```

All methods are async, even though `node:sqlite` is synchronous, so a networked database would fit without changing
callers.

| | `workspace/studio.db` |
|---|---|
| cards | table `cards(id, name, art_id, source_id, data JSON, updated)` |
| art library | table `art(id, name, width, height, hash UNIQUE, added)` |
| images | plain files: `uploads/`, `cards/<id>.png|webp`, `art-thumbs/` |

The Cards table's CSV export and import plan live in `src/domain/card-table.js` (pure: columns, pairing by id then
name, per-field diff) on top of `src/util/csv.js`. `POST /api/cards/import/preview` only plans; the UI applies the
planned patches through `/api/cards/:id/patch`, so each card is saved and queued for re-rendering exactly as in bulk edit.

UI preferences (library view, table columns) are in `workspace/settings.json` (`SettingsService`, `GET`/`POST /api/settings`),
not in the browser's localStorage: the desktop app serves the UI on a new port at every start, and localStorage is per port.
The Remembered values are kept there too (`rememberedValues`, and `rememberedValuesFilled` once the one-time fill from saved
cards has run), so they come back with the other settings.

SQLite uses Node's built-in `node:sqlite` (Node ≥ 22.13), WAL mode, and versioned migrations in
`src/data/sqlite/db.js` (`PRAGMA user_version`; append new steps, never edit shipped ones).

Blob keys are validated against strict patterns (no paths), so ids from requests can't reach outside the workspace.

**Replacing the database** (e.g. Postgres): implement the repository interfaces in `src/data/<name>/`, open them in
`createStore` and run `test/store.test.js` against them. No service or endpoint changes.

## Renderer and OCR per platform

Every caller opens the card renderer through the **Renderer seam**, `openRenderer({ jobs })` in `src/renderers/index.js`,
which documents the contract: `render(card, { artPath, template, setSymbolPath, artPlacement })` returns the PNG with what
the layout decided (`nameFit`, `ptAvoided`, `tokenText`, `textDropped`, per-phase times) and its **layout facts** (frames
drawn, the lines, final text size and box of each text box, dropped Text tags). Which renderer draws is a developer switch:
`CARD_RENDERER`, or `--renderer` on the CLIs; the Studio has no setting for it. What decides where things go on a real
card (rules text inset and italics, name and mana cost, type line and set symbol, P/T avoidance, holo stamp, collector
footer, full-art token rules box, frame picking) lives in `src/domain/card-layout.js`, shared by every renderer. An opened
renderer also says which templates it can draw (`templates`; `rendererTemplates(name)` without opening it); it fails with
a clear error for the others.

| Renderer | Switch name | Draws with | Templates |
|---|---|---|---|
| Card Conjurer (`src/renderers/cardconjurer/`) | `cardconjurer` (default) | Card Conjurer's editor page in a browser, fed by a local HTTP server | all |
| Built-in (`src/renderers/skia/`) | `skia` | Skia (`@napi-rs/canvas`) in Node worker threads, from the card pack only | regular (the others follow, one per issue) |

**The built-in renderer** (ADR 0002) opens `jobs` worker threads (`worker.js`), each with the card pack open (fonts
registered, images decoded on first use and kept); the main thread never draws. A worker draws a card
(`draw-card.js`) as Card Conjurer composes it: art (fitted to the art window, or placed as given), the frames (each kept
where its masks are; the last few frame stacks are kept, so a card being edited is cheap to draw again), the text boxes,
the set symbol, the collector footer, the corners cut out. `text-engine.js` is Card Conjurer's text engine ported:
every Text tag but `{elemid…}`, shrink-to-fit and one-line text, recording each line's text and ink. The P/T rule uses
that ink (`runsIntoPt` in the layout module) instead of a test draw. `frame-versions.js` holds each Card Conjurer frame
version's art window, set symbol box and text boxes. What stays in the renderer is Card Conjurer's own page code it ports (fitting
the art and the set symbol, the text engine, the corner cutout), not real-card rules: those come from the layout
module, and `cardToDraw` prepares the card the same way for both renderers. The PNG is encoded in the worker (zlib level 1, Paeth filter,
measured in `index.js`), and the raw RGBA comes back with it (`png.pixels`) so the Card library thumbnail is made without
decoding the PNG. Text is drawn in Skia's portable mode, so layout facts and pixels don't depend on the OS.

Card Conjurer (`src/renderers/cardconjurer/`) renders through a **page driver**, a private
detail of it: `driver.openPage({ base, viewport, onError })` returns `{ evaluate(fn, arg), waitFor(fn, timeout), close() }`,
and the driver blocks every request outside the local Card Conjurer server. Card Conjurer, the per-card files (art, set
symbols under `/__file/<id>/`) and the layout module (under `/__lib/`, imported by the page) come from one Node static
server shared by all pages. Card Conjurer's own `autoFrame` still picks the frames of regular and borderless cards; the
renderer checks that the layout module picks the same and logs a warning when it doesn't.

| Driver | Used by | Browser |
|---|---|---|
| `browsers/playwright.js` (outside Electron, loaded lazily) | CLIs, tests, `npm run studio` | installed Google Chrome via Playwright |
| `browsers/electron.js` (in Electron's main process) | desktop app, `desktop/smoke.js` | hidden Electron windows (one renderer process each) |

Both give the same pixels (verified within anti-aliasing on 48 cards). OCR is one JSON line protocol with a helper per
platform (`src/engines/ocr.js`): `bin/ocr` (Apple Vision, `tools/ocr.swift`) on macOS, `tools/ocr.ps1` (Windows'
built-in `Windows.Media.Ocr` through Windows PowerShell) on Windows. Windows reports word boxes only; each character gets
its word's box, which the extractor already splits evenly.

**Desktop app** (`desktop/main.js`): single instance; sets `CC_ROOT` / `OCR_BIN` to the app's resources folder when
packaged, then opens the renderer (Card Conjurer picks the Electron driver there) and calls `startStudio({ port: 0 })`, and the window loads
the returned loopback URL. Workspace: Electron's `userData/workspace`. The router accepts only loopback `Host` headers,
so web pages can't reach the API through DNS rebinding. Packaging: `electron-builder.yml` (Card Conjurer and the OCR
helper as `extraResources`, sharp unpacked from the archive, ad-hoc macOS signature in `desktop/after-pack.cjs`).

## Configuration

`src/config.js` reads flags and environment once; nothing else decides paths.

| Setting | Flag | Env | Default |
|---|---|---|---|
| port | `--port` | `PORT` | 4300 |
| cards rendered at once | `--jobs` | `JOBS` | 2 |
| card renderer | `--renderer` (CLIs) | `CARD_RENDERER` | `cardconjurer` |
| workspace folder | `--workspace` | `WORKSPACE` | `./workspace` |
| Card Conjurer folder | | `CC_ROOT` | `../cardconjurer-compact` if built, else `../cardconjurer` |
| card pack (built-in renderer) | | `CARD_PACK` | `./card-pack` (`npm run build:card-pack`) |
| OCR helper | | `OCR_BIN` | `bin/ocr` (macOS), `tools/ocr.ps1` (Windows) |
| log level | | `LOG_LEVEL` | `info` |
| log format | | `LOG_FORMAT` (`pretty` / `json`) | `pretty` |

## Logging

`src/util/logger.js`: `createLogger(scope)` returns `debug / info / warn / error` taking a message and an optional
fields object; `child(name)` nests scopes (`studio:render`). Warnings and errors go to stderr.

- The server logs startup, shutdown and 5xx errors at `info`/`error`, plus every request with status and duration at
  `debug` (`LOG_LEVEL=debug`). `LOG_FORMAT=json` writes one JSON object per line for log tools.
- CLIs use `createLogger(name, { plain: true })`: their report prints as plain lines. `cli/extract.js --debug`
  turns on the extractor's debug output (also in its worker threads).
- Renderers and engines log under their own scope (`cardconjurer`, `skia`, `extract`, `symbols`).

## Adding things

- **Endpoint**: create `server/endpoints/<area>.<action>.js` exporting `{ method, path, handler }`, add it to
  `server/endpoints/index.js`. Put the logic in a service.
- **Service**: one class with one responsibility under `src/services/`, dependencies as constructor arguments,
  wired in `src/services/index.js`. Pure rules go to `src/domain/`.
- **CLI**: `cli/<name>.js` that parses flags and calls services or engines, with a plain logger for output.

## Tests

`npm test` (Node's built-in test runner):

- `test/domain.test.js`: card rules (render text, footer defaults, bulk patch, download names).
- `test/renderer.test.js`: the Renderer seam: frames picked, text lines, sizes and boxes, dropped Text tags, the switch.
  Like the conformance suite, it runs the renderer `CARD_RENDERER` names, or every renderer when it isn't set.
- `test/skia-renderer.test.js`: the built-in renderer: the templates it draws, the raw pixels, the main thread kept
  free while it draws, and that it needs only the card pack (no Card Conjurer folder, no browser).
- `test/card-pack.test.js`: the card pack has every frame and mask frame picking can return (walked over every input it
  reads), every frame the golden baseline drew, every mana symbol and the fonts, and decodes to Card Conjurer's pixels.
- `test/golden.test.js`: the Renderer conformance suite. The golden card set (`test/golden/cards.js`: every template ×
  frame color × regular/legendary, layout edge cases, every Text tag) is rendered through the renderer the switch picks
  (every renderer when it isn't set; cards of templates a renderer doesn't draw yet skip) and compared with the baseline Card Conjurer rendered: layout facts exactly (`test/golden/facts.json`), pixels within
  a tolerance (mean per-channel difference at half size, against `test/golden/refs/<id>.webp`). `node tools/golden.js`
  regenerates the baseline (`--only id,…` for some cards), only when a layout change is meant.
- `test/store.test.js`: the SQLite store (cards, art, blobs, reopening).
- `test/logger.test.js`: formats, levels, scopes.
- `test/api-smoke.test.js`: starts the Studio on a temporary workspace and exercises every endpoint
  with self-made fixtures, using only the templates the chosen renderer draws (Card Conjurer needs Chrome; the extract
  step needs the OCR helper).

Render speed is measured separately with `node tools/render-timing.js` (cold start and per-card time through the seam);
the baseline numbers are in `docs/render-speed.md`. Extraction accuracy is measured separately with `cli/generate.js` + `cli/extract.js` + `cli/eval.js` (see README).

## Folder map

```
generator/
  desktop/       main.js (Electron app), smoke.js, switches.js, after-pack.cjs, icons/
  server/        main.js, app.js (startStudio), router.js, http.js, endpoints/
  src/
    config.js
    domain/      card.js, templates.js, card-layout.js, errors.js
    services/    *-service.js, index.js
    data/        index.js, blobs.js, sqlite/
    renderers/   index.js (the Renderer seam), cardconjurer/ (index.js, browsers/), skia/ (the built-in renderer: index.js, worker.js, draw-card.js, text-engine.js, assets.js, frame-versions.js), card-pack.js (the card pack's manifest, frames frame picking can return)
    engines/     extract-card, extract-pool, extract-worker, ocr, symbols, place-art, art-window, setsymbol
    util/        logger.js, pool.js, zip.js
  cli/           generate, extract, render, examples, eval
  card-pack/     the built-in renderer's frames, mana symbols and fonts (built by tools/build-card-pack.js)
  ui/            the Studio's browser app (index.html, app.js, style.css)
  tools/         ocr.swift / ocr.ps1 (OCR helpers), build-ocr, compact-cardconjurer, build-card-pack, sharp-binaries, make-icons, imgdiff, italic-fixtures, golden, render-timing
  test/          golden/ (the golden card set and its baseline)
  docs/          this document, render-speed.md
```
