# Generator architecture

The generator renders Magic-style cards with a local copy of Card Conjurer, reads finished card images back with OCR,
and pairs them with their original full-resolution art. It has three front doors:

- **Card Studio**: a local web app (`server/` + `ui/`) for editing, batch-processing and saving cards.
- **Desktop app** (`desktop/`): the same Studio in an Electron window for macOS and Windows, rendering with
  Electron's own Chromium.
- **CLIs** (`cli/`): scripted generation, extraction, re-rendering, evaluation and store migration.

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
  S --> G["src/engines/<br/>Card Conjurer, OCR, extraction, placement"]
  G --> BR["browsers/<br/>playwright.js · electron.js"]
  S --> DATA["src/data/<br/>repositories + blob stores"]
  DATA --> Q[("sqlite backend (default)<br/>studio.db")]
  DATA --> F[("files backend<br/>JSON")]
  DATA --> B[("images<br/>plain files")]
```

| Layer | Folder | Does | Never |
|---|---|---|---|
| Entrypoints | `server/main.js`, `desktop/main.js`, `cli/*.js` | read config/flags, pick the renderer and OCR, build the object graph (`server/app.js` `startStudio`), print results | hold business rules |
| HTTP | `server/router.js`, `server/http.js` | match method + path, parse bodies, send JSON or bytes, map errors to status codes | know what a card is |
| Endpoints | `server/endpoints/*.js` | read the request, call **one** service method, return its result | touch files, engines or stores |
| Services | `src/services/*.js` | the application logic, one responsibility each | see `req`/`res`, know which backend stores records |
| Domain | `src/domain/*.js` | pure functions and data: card record rules, templates, error types | do I/O |
| Engines | `src/engines/*.js` | heavy algorithms: rendering Card Conjurer in a browser page, OCR, text extraction, art matching math | know about the Studio |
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
  participant Render as RenderService
  participant Repo as CardRepository
  UI->>Router: POST /api/cards/:id/patch {footer:{set:"ABC"}}
  Router->>EP: handler({params, req, services})
  EP->>Cards: patch(id, body)
  Cards->>Repo: get(id)
  Cards->>Domain: applyPatch(card, patch)
  Cards->>Render: render(card) → png, notes
  Cards->>Repo: put(id, card)  (+ png / thumb to blob store)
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
| `RenderService` | card record → PNG: text via the domain, art via `ArtPlacementService`, pixels via Card Conjurer |
| `ArtPlacementService` | where art sits: found on the source card image (cached), fit to the window, user zoom/offset, edges filled from the source. Also used by `cli/render.js` |
| `CardService` | saved cards: save (render + record + PNG + thumbnail), get, list, patch, delete, images |
| `ArtLibraryService` | the art library: add (dedupe by hash, thumbnail), list, remove |
| `ArtMatchingService` | which library art a card image shows: fast visual ranking, then exact verification |
| `PairingService` | pair art with an uploaded card image or a saved card, remember placements |
| `ExtractService` | uploaded card image → editable card (OCR text, art crop, library match) |
| `ExportService` | downloads: cards' PNGs or art library originals as a ZIP, one art original, with safe, unique names |
| `AssetService` | the web UI files and Card Conjurer's mana symbols |
| `StudioInfoService` | what the UI needs to know (templates, card size, OCR availability) |

## Data layer

`createStore(config)` in `src/data/index.js` is the only code that knows which backend holds the records.
Everything else talks to these interfaces:

```
CardRepository   list() → [{id, card, updated}] newest first   get(id) → {card, updated} | null
                 put(id, card[, updated]) → updated            delete(id)
ArtRepository    list() newest first   get(id)   findByHash(hash)   add(item)   remove(id)
BlobStore        put(buf, ext) → key   write(key, buf)   read(key)   exists(key)   path(key)   delete(key)
```

All methods are async, even though both current backends are synchronous, so a networked database fits without
changing callers.

| | `STORE=sqlite` (default) | `STORE=files` |
|---|---|---|
| cards | table `cards(id, name, art_id, source_id, data JSON, updated)` | `workspace/cards/<id>.json` = `{card, updated}` |
| art library | table `art(id, name, width, height, hash UNIQUE, added)` | `workspace/art-library.json` |
| images | plain files for both: `uploads/`, `cards/<id>.png|webp`, `art-thumbs/` | same |

The Cards table's CSV export and import plan live in `src/domain/card-table.js` (pure: columns, pairing by id then
name, per-field diff) on top of `src/util/csv.js`. `POST /api/cards/import/preview` only plans; the UI applies the
planned patches through `/api/cards/:id/patch`, so each card is re-rendered exactly as in bulk edit.

UI preferences (library view, table columns) are in `workspace/settings.json` (`SettingsService`, `GET`/`POST /api/settings`),
not in the browser's localStorage: the desktop app serves the UI on a new port at every start, and localStorage is per port.

SQLite uses Node's built-in `node:sqlite` (Node ≥ 22.13), WAL mode, and versioned migrations in
`src/data/sqlite/db.js` (`PRAGMA user_version`; append new steps, never edit shipped ones).
When the server creates `studio.db` it imports an existing files store once (`createStore(..., { importFiles: true })`,
shared `src/data/copy-records.js`); the JSON files stay untouched. `npm run migrate-store` copies records between
backends on demand (`--from`/`--to`, default files → sqlite); it is safe to re-run.

Blob keys are validated against strict patterns (no paths), so ids from requests can't reach outside the workspace.

**Adding a backend** (e.g. Postgres): add `src/data/<name>/card-repo.js` and `art-repo.js` that implement the
interfaces, add a branch in `createStore`, and add the name to the loop in `test/store-contract.test.js`. No
service or endpoint changes.

## Renderer and OCR per platform

`openCardConjurer({ driver })` renders through a **page driver**: `driver.openPage({ base, viewport, onError })` returns
`{ evaluate(fn, arg), waitFor(fn, timeout), close() }`, and the driver blocks every request outside the local Card
Conjurer server. Card Conjurer and the per-card files (art, set symbols under `/__file/<id>/`) come from one Node static
server shared by all pages.

| Driver | Used by | Browser |
|---|---|---|
| `browsers/playwright.js` (default, loaded lazily) | CLIs, tests, `npm run studio` | installed Google Chrome via Playwright |
| `browsers/electron.js` | desktop app, `desktop/smoke.js` | hidden Electron windows (one renderer process each) |

Both give the same pixels (verified within anti-aliasing on 48 cards). OCR is one JSON line protocol with a helper per
platform (`src/engines/ocr.js`): `bin/ocr` (Apple Vision, `tools/ocr.swift`) on macOS, `tools/ocr.ps1` (Windows'
built-in `Windows.Media.Ocr` through Windows PowerShell) on Windows. Windows reports word boxes only; each character gets
its word's box, which the extractor already splits evenly.

**Desktop app** (`desktop/main.js`): single instance; sets `CC_ROOT` / `OCR_BIN` to the app's resources folder when
packaged, then imports the engines and calls `startStudio({ port: 0 })` with the Electron driver and the window loads
the returned loopback URL. Workspace: Electron's `userData/workspace`. The router accepts only loopback `Host` headers,
so web pages can't reach the API through DNS rebinding. Packaging: `electron-builder.yml` (Card Conjurer and the OCR
helper as `extraResources`, sharp unpacked from the archive, ad-hoc macOS signature in `desktop/after-pack.cjs`).

## Configuration

`src/config.js` reads flags and environment once; nothing else decides paths or backends.

| Setting | Flag | Env | Default |
|---|---|---|---|
| port | `--port` | `PORT` | 4300 |
| renderers (headless Chrome instances) | `--jobs` | `JOBS` | 2 |
| store backend | `--store` | `STORE` | `sqlite` (`files` also available) |
| workspace folder | `--workspace` | `WORKSPACE` | `./workspace` |
| Card Conjurer folder | | `CC_ROOT` | `../cardconjurer-compact` if built, else `../cardconjurer` |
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
- Engines log under their own scope (`cardconjurer`, `extract`, `symbols`).

## Adding things

- **Endpoint**: create `server/endpoints/<area>.<action>.js` exporting `{ method, path, handler }`, add it to
  `server/endpoints/index.js`. Put the logic in a service.
- **Service**: one class with one responsibility under `src/services/`, dependencies as constructor arguments,
  wired in `src/services/index.js`. Pure rules go to `src/domain/`.
- **CLI**: `cli/<name>.js` that parses flags and calls services or engines, with a plain logger for output.

## Tests

`npm test` (Node's built-in test runner):

- `test/domain.test.js`: card rules (render text, footer defaults, bulk patch, download names).
- `test/store-contract.test.js`: the same suite against every backend.
- `test/logger.test.js`: formats, levels, scopes.
- `test/api-smoke.test.js`: starts the Studio on a temporary workspace for each backend and exercises every endpoint
  with self-made fixtures (needs Chrome; the extract step needs the OCR helper).

Extraction accuracy is measured separately with `cli/generate.js` + `cli/extract.js` + `cli/eval.js` (see README).

## Folder map

```
generator/
  desktop/       main.js (Electron app), smoke.js, switches.js, after-pack.cjs, icons/
  server/        main.js, app.js (startStudio), router.js, http.js, endpoints/
  src/
    config.js
    domain/      card.js, templates.js, errors.js
    services/    *-service.js, index.js
    data/        index.js, blobs.js, copy-records.js, files/, sqlite/
    engines/     cardconjurer, browsers/, extract-card, extract-pool, extract-worker, ocr, symbols, place-art, art-window, setsymbol
    util/        logger.js, pool.js, zip.js
  cli/           generate, extract, render, examples, eval, migrate-store
  ui/            the Studio's browser app (index.html, app.js, style.css)
  tools/         ocr.swift / ocr.ps1 (OCR helpers), build-ocr, compact-cardconjurer, sharp-binaries, make-icons, imgdiff, italic-fixtures
  test/
  docs/          this document
```
