// Mana-symbol detection by masked normalized cross-correlation against Card Conjurer's own symbol SVGs.
import sharp from 'sharp';
import path from 'node:path';
import { CC_ROOT } from '../renderers/cardconjurer/index.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('symbols');

const T = 28; // template disc diameter (px) used for matching
const STRIDE = 2; // search step (px at template scale); match peaks are wider than this
const COLORS = ['w', 'u', 'b', 'r', 'g'];
const HYBRID = ['wu', 'wb', 'ub', 'ur', 'br', 'bg', 'rg', 'rw', 'gw', 'gu'];
// [svg file, text code, relative size]  — hybrid / phyrexian symbols are drawn 1.2x larger by Card Conjurer
const SYMBOLS = [
  ...Array.from({ length: 21 }, (_, n) => [String(n), `{${n}}`, 1]),
  ...COLORS.map((c) => [c, `{${c.toUpperCase()}}`, 1]),
  ['c', '{C}', 1], ['x', '{X}', 1], ['s', '{S}', 1], ['t', '{T}', 1], ['untap', '{untap}', 1],
  ...HYBRID.map((h) => [h, `{${h[0].toUpperCase()}/${h[1].toUpperCase()}}`, 1.2]),
  ...COLORS.map((c) => [`2${c}`, `{2/${c.toUpperCase()}}`, 1.2]),
  ...COLORS.map((c) => [`${c}p`, `{${c.toUpperCase()}/P}`, 1.2]),
];

let templateGroups; // Map size -> {size, mask:[[dx,dy]], templates:[{code, vec}], matrix, inner, outer}

async function loadTemplates() {
  if (templateGroups) return templateGroups;
  templateGroups = new Map();
  for (const [file, code, rel] of SYMBOLS) {
    const size = Math.round(T * rel);
    if (!templateGroups.has(size)) {
      const mask = [];
      const r = size * 0.42, c = (size - 1) / 2;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if ((x - c) ** 2 + (y - c) ** 2 <= r * r) mask.push([x, y]);
      // sample points just inside / just outside the disc edge (same radii as discStats), for the cheap pre-check
      const ring = (f) => Array.from({ length: 32 }, (_, a) => [Math.round(c + Math.cos(a / 16 * Math.PI) * f * size), Math.round(c + Math.sin(a / 16 * Math.PI) * f * size)]);
      templateGroups.set(size, { size, mask, templates: [], inner: ring(0.40), outer: ring(0.63), pad: Math.ceil(0.63 * size - size / 2) + 1 });
    }
    const g = templateGroups.get(size);
    const { data } = await sharp(path.join(CC_ROOT, 'img/manaSymbols', file + '.svg'), { density: 300 })
      .resize(size, size).flatten({ background: '#808080' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const vec = new Float32Array(g.mask.length * 3);
    g.mask.forEach(([x, y], k) => { for (let ch = 0; ch < 3; ch++) vec[k * 3 + ch] = data[(y * size + x) * 3 + ch]; });
    normalize(vec);
    g.templates.push({ code, file, vec });
  }
  for (const g of templateGroups.values()) {
    const L = g.mask.length * 3; // all templates of a size in one contiguous matrix (rows = templates)
    g.matrix = new Float32Array(L * g.templates.length);
    g.templates.forEach((t, k) => g.matrix.set(t.vec, k * L));
  }
  return templateGroups;
}

function normalize(v) {
  let m = 0; for (const x of v) m += x; m /= v.length;
  let n = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; n += v[i] * v[i]; }
  n = Math.sqrt(n) || 1; for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

// Box-filter resample of a region of an RGB image by scale s (<1 = shrink).
function resample(img, x0, y0, w, h, s) {
  const ow = Math.max(1, Math.floor(w * s)), oh = Math.max(1, Math.floor(h * s));
  const out = new Float32Array(ow * oh * 3);
  for (let oy = 0; oy < oh; oy++) {
    const sy0 = y0 + oy / s, sy1 = y0 + (oy + 1) / s;
    for (let ox = 0; ox < ow; ox++) {
      const sx0 = x0 + ox / s, sx1 = x0 + (ox + 1) / s;
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = Math.floor(sy0); y < Math.ceil(sy1); y++) {
        if (y < 0 || y >= img.height) continue;
        for (let x = Math.floor(sx0); x < Math.ceil(sx1); x++) {
          if (x < 0 || x >= img.width) continue;
          const i = (y * img.width + x) * img.channels;
          r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
        }
      }
      const o = (oy * ow + ox) * 3;
      out[o] = r / (n || 1); out[o + 1] = g / (n || 1); out[o + 2] = b / (n || 1);
    }
  }
  return { data: out, width: ow, height: oh };
}

/**
 * Find mana symbols whose centers lie on a horizontal line.
 * img: {data,width,height,channels}; cy: center line (px); xRanges: [[x0,x1],...] (px) where centers may lie;
 * dRange: [dmin,dmax] expected disc diameter (px). Returns [{code, file, cx, cy, d, score}] sorted by cx.
 */
export async function findSymbols(img, { cy, xRanges, dRange, threshold = 0.6, steps = 5, minContrast = 0, preContrast = minContrast * 0.6, debug = false }) {
  const groups = await loadTemplates();
  const cands = [];
  for (let k = 0; k < steps; k++) {
    const d = dRange[0] + (dRange[1] - dRange[0]) * (steps === 1 ? 0.5 : k / (steps - 1));
    const s = T / d;
    for (const [rx0, rx1] of xRanges) {
      if (rx1 - rx0 < 2) continue;
      for (const g of groups.values()) {
        const S = g.size, P = g.pad, L = g.mask.length * 3, nT = g.templates.length;
        // region holds every template position whose center lies in [rx0, rx1] (plus P px for the outer ring)
        const half = S / 2 / s, padSrc = P / s;
        const x0 = rx0 - half - padSrc, y0 = cy - half - 0.35 * d - padSrc; // OCR line centers shift with ascenders/descenders
        const reg = resample(img, x0, y0, rx1 - rx0 + 2 * (half + padSrc), 2 * (half + padSrc) + 0.7 * d, s);
        const W3 = reg.width * 3, data = reg.data;
        const off = Int32Array.from(g.mask, ([mx, my]) => my * W3 + mx * 3);
        const inOff = Int32Array.from(g.inner, ([x, y]) => y * W3 + x * 3);
        const outOff = Int32Array.from(g.outer, ([x, y]) => y * W3 + x * 3);
        const patch = new Float32Array(L), mat = g.matrix;
        const pxMax = reg.width - S - P, pyMax = reg.height - S - P;
        // cheap disc check: median colour just inside vs just outside the edge, like discStats (medians
        // ignore stray glyph strokes, so plain text measures background vs background ≈ 0)
        const nIn = inOff.length, nOut = outOff.length;
        const ringBuf = [0, 1, 2].map(() => [new Float32Array(nIn), new Float32Array(nOut)]);
        const ringContrast = (base) => {
          let sum = 0;
          for (let ch = 0; ch < 3; ch++) {
            const [a, b] = ringBuf[ch];
            for (let m = 0; m < nIn; m++) a[m] = data[base + inOff[m] + ch];
            for (let m = 0; m < nOut; m++) b[m] = data[base + outOff[m] + ch];
            a.sort(); b.sort();
            const dm = a[nIn >> 1] - b[nOut >> 1];
            sum += dm * dm;
          }
          return Math.sqrt(sum);
        };
        let bestK = 0;
        const scoreAt = (px, py) => {
          if (px < P || py < P || px > pxMax || py > pyMax) return -1;
          const base = py * W3 + px * 3;
          let mean = 0;
          for (let m = 0, j = 0; m < off.length; m++, j += 3) {
            const i = base + off[m];
            const r = data[i], gg = data[i + 1], b = data[i + 2];
            patch[j] = r; patch[j + 1] = gg; patch[j + 2] = b; mean += r + gg + b;
          }
          mean /= L;
          let n = 0;
          for (let j = 0; j < L; j++) { const v = patch[j] - mean; patch[j] = v; n += v * v; }
          if (n === 0) return -1;
          let best = -2;
          for (let t = 0, o = 0; t < nT; t++, o += L) {
            let dot = 0;
            for (let j = 0; j < L; j++) dot += mat[o + j] * patch[j];
            if (dot > best) { best = dot; bestK = t; }
          }
          return best / Math.sqrt(n);
        };
        // coarse grid (pre-check, then relaxed NCC threshold), refined around each hit at full resolution
        for (let py = P; py <= pyMax; py += STRIDE) {
          for (let px = P; px <= pxMax; px += STRIDE) {
            if (preContrast > 0 && ringContrast(py * W3 + px * 3) < preContrast) continue;
            let best = scoreAt(px, py), bk = bestK, bx = px, by = py;
            if (best < threshold - 0.15) continue;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
              if (!dx && !dy) continue;
              const q = scoreAt(px + dx, py + dy);
              if (q > best) { best = q; bk = bestK; bx = px + dx; by = py + dy; }
            }
            if (best >= threshold) {
              const t = g.templates[bk];
              cands.push({ code: t.code, file: t.file, score: best, d: S / s, cx: x0 + (bx + S / 2) / s, cy: y0 + (by + S / 2) / s });
            }
          }
        }
      }
    }
  }
  // non-maximum suppression; a candidate must also look like a disc (rim differs from what surrounds it),
  // which rejects plain digits/punctuation in running text that correlate well with symbol glyphs.
  cands.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const c of cands) {
    if (!kept.every((k) => Math.abs(k.cx - c.cx) > 0.6 * Math.min(k.d, c.d) || Math.abs(k.cy - c.cy) > 0.6 * Math.min(k.d, c.d))) continue;
    const disc = discStats(img, c);
    Object.assign(c, disc);
    if (disc.contrast >= minContrast) kept.push(c);
    else if (debug) log.debug('symbol rejected', { code: c.code, score: +c.score.toFixed(2), contrast: Math.round(disc.contrast) });
  }
  return kept.sort((a, b) => a.cx - b.cx);
}

// Median colour of a ring just inside the disc edge vs a ring just outside it.
function discStats(img, { cx, cy, d }) {
  const ring = (r0, r1) => {
    const px = [];
    for (let a = 0; a < 48; a++) for (const f of [r0, (r0 + r1) / 2, r1]) {
      const x = Math.round(cx + Math.cos((a / 48) * 2 * Math.PI) * f * d), y = Math.round(cy + Math.sin((a / 48) * 2 * Math.PI) * f * d);
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const i = (y * img.width + x) * img.channels;
      px.push([img.data[i], img.data[i + 1], img.data[i + 2]]);
    }
    return px;
  };
  const med = (px, ch) => { const v = px.map((p) => p[ch]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)] ?? 0; };
  const inner = ring(0.36, 0.44), outer = ring(0.58, 0.68);
  const mi = [0, 1, 2].map((ch) => med(inner, ch)), mo = [0, 1, 2].map((ch) => med(outer, ch));
  return { contrast: Math.hypot(mi[0] - mo[0], mi[1] - mo[1], mi[2] - mo[2]) };
}

/**
 * Estimate the slant of text inside a box (px). Returns the shear (tan of lean angle) that makes vertical
 * strokes sharpest: ~0 for upright text, ~0.15–0.3 for italic. Polarity-independent (uses horizontal gradients).
 */
export function textSlant(img, x0, x1, y0, y1) {
  x0 = Math.max(1, Math.round(x0)); x1 = Math.min(img.width - 2, Math.round(x1));
  y0 = Math.max(0, Math.round(y0)); y1 = Math.min(img.height - 1, Math.round(y1));
  const w = x1 - x0, h = y1 - y0;
  if (w < 8 || h < 8) return 0;
  const lum = (x, y) => { const i = (y * img.width + x) * img.channels; return img.data[i] * 0.3 + img.data[i + 1] * 0.59 + img.data[i + 2] * 0.11; };
  const pts = []; // strong horizontal-gradient pixels
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const g = lum(x + 1, y) - lum(x - 1, y);
    if (g * g > 400) pts.push([x - x0, y - y0, Math.abs(g)]);
  }
  if (pts.length < 20) return 0;
  const yc = h / 2, pad = Math.ceil(0.6 * h);
  let best = 0, bestScore = -1;
  for (let t = -0.4; t <= 0.6001; t += 0.025) {
    // linear splatting into 2px bins (rounding to whole pixels would favour t = 0)
    const hist = new Float64Array(Math.ceil((w + 2 * pad) / 2) + 2);
    for (const [x, y, e] of pts) {
      const p = (x - t * (yc - y) + pad) / 2, i = Math.floor(p), f = p - i;
      hist[i] += e * (1 - f); hist[i + 1] += e * f;
    }
    let s = 0; for (const v of hist) s += v * v;
    if (s > bestScore) { bestScore = s; best = t; }
  }
  return best;
}
