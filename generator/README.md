# MTG card generator / extractor (Card Conjurer, local)

Drives the local `../cardconjurer` app (a git submodule: `git submodule update --init` after cloning) in headless Chrome. Requires macOS (Vision OCR), Google Chrome, Node 20, Xcode CLT (`swiftc`).

```
npm install            # also builds bin/ocr (Apple Vision OCR helper)
```

## 1. Generate random sample cards
```
node generate.mjs [count] [outDir] [seed]      # -> outDir/*.png + cards.json
```

## 2. Extract text from card images
```
node extract.mjs <imagesDir|image...> [--out results.json] [--crops dir] [--debug]
```
For each image (PNG/JPG/WebP…, any resolution, card aspect ratio, M15-style frame) it writes to `results.json`:
`name`, `mana` (e.g. `{2}{W}`), `type`, `oracle` (rules, one ability per line), `flavor`,
`rules` (Card Conjurer syntax: oracle + `{flavor}` + flavor), `pt`, `artCrop` (art cut from the source), `warnings`.

- Text: Apple Vision OCR. Mana symbols (title and inline, e.g. `{T}`, `Ward {2}`): template matching against
  Card Conjurer's own symbol SVGs. Paragraphs and the flavor divider come from layout + text cues.
- Cards with `warnings` should be reviewed. You can edit `results.json` by hand before rendering.

## 3. Re-render in high quality with full-resolution art
```
node render.mjs results.json [--art <dir>] [--out <dir>] [--no-fallback]
```
Art pairing (first match wins; names compared case-insensitively ignoring spaces/punctuation):
1. `"art": "path/to/file.png"` on the card in results.json
2. art file named like the source image: `01-Ember_Drake.png` → `art/01-Ember_Drake.jpg`
3. same without the leading number: `art/Ember_Drake.webp`
4. art named after the card: `art/ember drake.png`
5. fallback: the low-res art crop from the source image (warns), or blank with `--no-fallback`

Output is 2010×2814 PNG plus `rendered.json` listing which art each card used. Art smaller than the
1704×1246 art window is flagged as upscaled. Unpaired art files are listed at the end.

## Accuracy check
`node eval.mjs <truth cards.json> <results.json>` compares extraction with `generate.mjs` ground truth.
Generated images are not committed; the seed makes them reproducible:
```
node generate.mjs 12 ./testdata 2024
node extract.mjs testdata --out testdata/results.json
node eval.mjs testdata/cards.json testdata/results.json   # 12/12 on every field
```
