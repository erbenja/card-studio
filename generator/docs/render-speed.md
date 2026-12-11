# Render speed baseline

How fast each renderer starts and draws a card, measured with `node tools/render-timing.js` through the Renderer seam.
Compare renderers only on the same machine, with the same cards and art. The built-in renderer must beat Card Conjurer on
cold start and per card before it becomes the default (spec #22).

- **Cold start**: open the renderer and get the first card (median of fresh renderers, one after another in one process).
- **Per card**: the fixed card mix (a regular rare creature, a common instant, a gold mythic) rendered one at a time
  with `jobs: 1` after a warm-up. Median wall time per card, and the median of each phase the renderer reports.

## Card Conjurer (2026-12-11)

Machine: Apple M1 Max (10 cores, 32 GB), macOS (Darwin 25.5.0, arm64), Node v24.16.0, Google Chrome through Playwright,
GPU "ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Max)".

| Art | Cold start: open | Cold start: first card | Per card |
|---|---|---|---|
| Golden art (1600×1200 PNG, `test/golden/art.png`), `--cold 5 --rounds 10` | 735 ms | 1051 ms | 180 ms |
| Large art (4000×3000 JPEG of noise, 9 MB), `--cold 3 --rounds 10` | 807 ms | 1357 ms | 414 ms |

Per-card phases (median ms):

| Art | art | frameLoad | footer | ptCheck | drawFrames | drawText | drawCard | encode | total |
|---|---|---|---|---|---|---|---|---|---|
| Golden art | 3 | 19 | 1 | 7 | 38 | 1 | 2 | 82 | 180 |
| Large art | 31 | 20 | 1 | 7 | 38 | 1 | 102 | 121 | 414 |

The large art was made with
`sharp({ create: { width: 4000, height: 3000, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).jpeg({ quality: 90 })`.
Noise doesn't compress, so the PNG encode is slower than with a photo.

## Built-in renderer, regular template (2026-12-11)

Same machine, Node v24.16.0, `@napi-rs/canvas` 1.2.1, `--renderer skia` (issue #26). PNG at zlib level 1 with the
Paeth filter.

| Art | Cold start: open | Cold start: first card | Per card |
|---|---|---|---|
| Golden art, `--cold 5 --rounds 10` | 35 ms | 307 ms | 136 ms |
| Large art (the same 4000×3000 noise JPEG), `--cold 3 --rounds 10` | 36 ms | 540 ms | 379 ms |

Per-card phases (median ms). Drawing is deferred in Skia: a phase's time lands where the drawing is next needed, mostly
in `drawCard` and `encode` (which includes rasterizing the card).

| Art | drawArt | drawCard | encode | pixels | total |
|---|---|---|---|---|---|
| Golden art | 1 | 44 | 85 | 4 | 135 |
| Large art | 104 | 0 | 268 | 5 | 378 |

The timing mix repeats three cards, so their composed frames are always among the few a worker keeps (as when a card
is being edited). With frames that change on every card (the 22 regular golden color cards in turn, golden art,
`jobs: 1`), the median per card is 188 ms for the built-in renderer and 177 ms for Card Conjurer: composing the frames
then costs about 45 ms.
