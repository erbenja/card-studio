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
