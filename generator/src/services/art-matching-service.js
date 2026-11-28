// Which library art a card image shows.
//
// Two stages: a fast visual ranking of every library image against an art-only region of the card (tiny grayscale
// samples, a few zoom levels and shifts), then placeArt()'s exact scale/offset search on the best few candidates
// (plus any whose file name matches the card name).
import path from 'node:path';
import sharp from 'sharp';
import { placeArt, ART_REGIONS } from '../engines/place-art.js';
import { fitPlacement } from '../engines/art-window.js';
import { CARD_SIZE } from '../domain/templates.js';
import { MIN_MATCH } from './art-placement-service.js';

const [W, H] = CARD_SIZE;
const THUMB = 320;          // library thumbnail long side
const GRID = 48;            // fingerprint width in samples
const slug = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
const stem = (f) => path.basename(f, path.extname(f));

async function grayRaw(input, width) {
  const { data, info } = await sharp(input).rotate().flatten({ background: '#000' }).resize({ width }).toColourspace('b-w').raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
function bilinear(img, x, y) {
  x = Math.min(img.w - 1.001, Math.max(0, x)); y = Math.min(img.h - 1.001, Math.max(0, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = y0 * img.w + x0;
  return (img.data[i] * (1 - fx) + img.data[i + 1] * fx) * (1 - fy) + (img.data[i + img.w] * (1 - fx) + img.data[i + img.w + 1] * fx) * fy;
}
function normalize(v) {
  let m = 0; for (const x of v) m += x; m /= v.length;
  let n = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; n += v[i] * v[i]; }
  n = Math.sqrt(n) || 1; for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

export class ArtMatchingService {
  /** @param {{library: import('./art-library-service.js').ArtLibraryService, uploads: import('./upload-service.js').UploadService}} deps */
  constructor({ library, uploads }) {
    Object.assign(this, { library, uploads });
    this.gray = new Map(); // art id -> decoded grayscale thumbnail
  }
  forget(id) { this.gray.delete(id); }

  async #grayThumb(item) {
    if (!this.gray.has(item.id)) this.gray.set(item.id, await grayRaw(this.library.thumbPath(item.id), THUMB));
    return this.gray.get(item.id);
  }

  /**
   * Rank library art by how well it matches the card's art region (fast), optionally verifying the top
   * candidates with placeArt (exact placement, ~1 s each).
   * @returns {{ranked: [{id, name, score, nameMatch}], best: {id, name, placement, score} | null}}
   */
  async match(sourceFile, template, cardName = '', { verify = true, top = 3 } = {}) {
    const items = await this.library.items();
    const region = ART_REGIONS[template] || ART_REGIONS.regular;
    const rx = region.x * W, ry = region.y * H, rw = region.width * W, rh = region.height * H;
    const gh = Math.max(8, Math.round(GRID * rh / rw));
    // card side: the art region sampled on a GRID x gh grid
    const card = await grayRaw(await sharp(sourceFile).rotate().resize(640, Math.round(640 * H / W), { fit: 'fill' }).png().toBuffer(), 640);
    const k = card.w / W;
    const cardVec = new Float32Array(GRID * gh);
    for (let v = 0; v < gh; v++) for (let u = 0; u < GRID; u++) cardVec[v * GRID + u] = bilinear(card, (rx + (u + 0.5) * rw / GRID) * k, (ry + (v + 0.5) * rh / gh) * k);
    normalize(cardVec);

    const wanted = slug(cardName);
    const ranked = [];
    for (const item of items) {
      const thumb = await this.#grayThumb(item);
      const fit = fitPlacement(template, item.width, item.height);
      const t = thumb.w / item.width; // thumb px per art px
      let best = -1;
      // generated cards often place art off-center (e.g. full-art frames start the art lower), so shifts are generous
      for (const zoom of [1, 1.15, 1.3, 1.5]) for (const sx of [-0.16, -0.08, 0, 0.08, 0.16]) for (const sy of [-0.24, -0.16, -0.08, 0, 0.08, 0.16, 0.24]) {
        // art scaled by zoom around the window, shifted by a fraction of the region size
        const scale = fit.scale * zoom;
        const ox = fit.x * W - (zoom - 1) * item.width * fit.scale / 2 + sx * rw, oy = fit.y * H - (zoom - 1) * item.height * fit.scale / 2 + sy * rh;
        const vec = new Float32Array(GRID * gh);
        for (let v = 0; v < gh; v++) for (let u = 0; u < GRID; u++) {
          const cx = rx + (u + 0.5) * rw / GRID, cy = ry + (v + 0.5) * rh / gh;
          vec[v * GRID + u] = bilinear(thumb, ((cx - ox) / scale) * t, ((cy - oy) / scale) * t);
        }
        normalize(vec);
        let dot = 0; for (let i = 0; i < vec.length; i++) dot += vec[i] * cardVec[i];
        if (dot > best) best = dot;
      }
      const s = slug(stem(item.name));
      ranked.push({ id: item.id, name: item.name, score: +best.toFixed(3), nameMatch: !!wanted && !!s && (s === wanted || s.includes(wanted) || wanted.includes(s)) });
    }
    ranked.sort((a, b) => b.score - a.score);
    if (!verify) return { ranked, best: null };

    const candidates = [...new Set([...ranked.filter((r) => r.nameMatch), ...ranked.slice(0, top)])];
    let best = null;
    for (const c of candidates) {
      const p = await placeArt(sourceFile, this.uploads.path(c.id), template);
      c.placeScore = p ? p.score : null;
      if (p && p.score >= MIN_MATCH && (!best || p.score > best.score)) best = { id: c.id, name: c.name, placement: p, score: p.score };
      if (best && best.score >= 0.9) break; // unambiguous: no need to verify the rest
    }
    return { ranked, best };
  }
}
