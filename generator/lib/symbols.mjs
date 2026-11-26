// Mana-symbol detection by masked normalized cross-correlation against Card Conjurer's own symbol SVGs.
import sharp from 'sharp';
import path from 'node:path';
import { CC_ROOT } from './cardconjurer.mjs';

const T = 28; // template disc diameter (px) used for matching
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

let templateGroups; // Map size -> {size, mask:[[dx,dy]], templates:[{code, vec}]}

async function loadTemplates() {
  if (templateGroups) return templateGroups;
  templateGroups = new Map();
  for (const [file, code, rel] of SYMBOLS) {
    const size = Math.round(T * rel);
    if (!templateGroups.has(size)) {
      const mask = [];
      const r = size * 0.42, c = (size - 1) / 2;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if ((x - c) ** 2 + (y - c) ** 2 <= r * r) mask.push([x, y]);
      templateGroups.set(size, { size, mask, templates: [] });
    }
    const g = templateGroups.get(size);
    const { data } = await sharp(path.join(CC_ROOT, 'img/manaSymbols', file + '.svg'), { density: 300 })
      .resize(size, size).flatten({ background: '#808080' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const vec = new Float32Array(g.mask.length * 3);
    g.mask.forEach(([x, y], k) => { for (let ch = 0; ch < 3; ch++) vec[k * 3 + ch] = data[(y * size + x) * 3 + ch]; });
    normalize(vec);
    g.templates.push({ code, file, vec });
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
export async function findSymbols(img, { cy, xRanges, dRange, threshold = 0.6, steps = 5, minContrast = 0, debug = false }) {
  const groups = await loadTemplates();
  const cands = [];
  for (let k = 0; k < steps; k++) {
    const d = dRange[0] + (dRange[1] - dRange[0]) * (steps === 1 ? 0.5 : k / (steps - 1));
    const s = T / d;
    for (const [rx0, rx1] of xRanges) {
      if (rx1 - rx0 < 2) continue;
      for (const g of groups.values()) {
        const half = g.size / 2 / s; // half template size in source px
        const x0 = rx0 - half, y0 = cy - half - 0.35 * d; // OCR line centers shift with ascenders/descenders
        const reg = resample(img, x0, y0, rx1 - rx0 + 2 * half, 2 * half + 0.7 * d, s);
        const patch = new Float32Array(g.mask.length * 3);
        for (let py = 0; py + g.size <= reg.height; py++) {
          for (let px = 0; px + g.size <= reg.width; px++) {
            g.mask.forEach(([mx, my], m) => {
              const i = ((py + my) * reg.width + px + mx) * 3;
              patch[m * 3] = reg.data[i]; patch[m * 3 + 1] = reg.data[i + 1]; patch[m * 3 + 2] = reg.data[i + 2];
            });
            normalize(patch);
            let best = -1, bt = null;
            for (const t of g.templates) {
              let dot = 0; const v = t.vec;
              for (let i = 0; i < v.length; i++) dot += v[i] * patch[i];
              if (dot > best) { best = dot; bt = t; }
            }
            if (best >= threshold) {
              cands.push({ code: bt.code, file: bt.file, score: best, d: g.size / s,
                cx: x0 + (px + g.size / 2) / s, cy: y0 + (py + g.size / 2) / s });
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
    else if (debug) console.log('      rejected', c.code, c.score.toFixed(2), `contrast=${disc.contrast.toFixed(0)}`);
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
