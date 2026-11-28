// Find where a hi-res art image sits on a source card (scale + offset), so a re-render can place it the
// same way instead of auto-fitting. Coarse-to-fine search of normalized cross-correlation (grayscale)
// between an art-only region of the source card and the scaled art.
import sharp from 'sharp';

const W = 2010, H = 2814; // card space the placement is expressed in
// art-only regions (card fractions) that no frame element covers, per template
export const ART_REGIONS = {
  regular: { x: 0.09, y: 0.125, width: 0.82, height: 0.42 },
  borderless: { x: 0.04, y: 0.13, width: 0.92, height: 0.40 },
};

// decode once to raw grayscale, then resize from memory (decoding a PNG per tried scale dominated the time)
async function decodeGray(file) {
  const { data, info } = await sharp(file).rotate().flatten({ background: '#000' }).toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 1) throw new Error(`expected 1 grayscale channel, got ${info.channels}`);
  return { data, raw: { width: info.width, height: info.height, channels: 1 } };
}
async function gray(img, w, h) {
  const data = await sharp(img.data, { raw: img.raw }).resize(w, h, { fit: 'fill' }).toColourspace('b-w').raw().toBuffer();
  return Float32Array.from(data);
}

/**
 * @returns {{x, y, scale, score}} x/y = art top-left as card fractions, scale = card px (2010 wide) per art px,
 *   score = NCC in [-1, 1]; or null if the art can't cover the region.
 */
export async function placeArt(sourceFile, artFile, template = 'regular') {
  const r = ART_REGIONS[template] || ART_REGIONS.regular;
  const [srcImg, artImg] = await Promise.all([decodeGray(sourceFile), decodeGray(artFile)]);
  const aw = artImg.raw.width, ah = artImg.raw.height;
  const rx = r.x * W, ry = r.y * H, rw = r.width * W, rh = r.height * H;
  const sMin = Math.max(rw / aw, rh / ah); // smallest scale at which the art covers the region

  // NCC of the source region against the art scaled by s, for art top-left offsets (ox, oy) in card px
  async function search(f, scales, offsets) {
    const cw = Math.round(W * f), ch = Math.round(H * f);
    const src = await gray(srcImg, cw, ch);
    const px = Math.round(rx * f), py = Math.round(ry * f), pw = Math.round(rw * f), ph = Math.round(rh * f);
    const patch = new Float32Array(pw * ph);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) patch[y * pw + x] = src[(py + y) * cw + px + x];
    const n = patch.length, pm = patch.reduce((a, b) => a + b, 0) / n;
    for (let i = 0; i < n; i++) patch[i] -= pm;
    const pn = Math.sqrt(patch.reduce((a, b) => a + b * b, 0));
    let best = null;
    for (const s of scales) {
      const sw = Math.round(aw * s * f), sh = Math.round(ah * s * f);
      if (sw < pw || sh < ph) continue;
      const a = await gray(artImg, sw, sh);
      for (const [ox, oy] of offsets(s)) {
        const ax = px - Math.round(ox * f), ay = py - Math.round(oy * f); // patch origin inside the scaled art
        if (ax < 0 || ay < 0 || ax + pw > sw || ay + ph > sh) continue;
        let sa = 0, saa = 0, sap = 0;
        for (let y = 0; y < ph; y++) {
          const row = (ay + y) * sw + ax, prow = y * pw;
          for (let x = 0; x < pw; x++) { const v = a[row + x]; sa += v; saa += v * v; sap += v * patch[prow + x]; }
        }
        const den = Math.sqrt(Math.max(saa - (sa * sa) / n, 1e-9)) * pn;
        const score = sap / den; // patch is zero-mean, so sum(a*p) needs no mean correction
        if (!best || score > best.score) best = { s, ox, oy, score };
      }
    }
    return best;
  }
  const range = (a, b, step) => { const out = []; for (let v = a; v <= b + 1e-9; v += step) out.push(v); return out; };

  // 1. coarse: scales from "just covers the region" to 2x that, every offset that keeps the region covered
  const f1 = 0.04;
  let best = await search(f1, range(Math.log(sMin), Math.log(sMin * 2), 0.02).map(Math.exp), (s) => {
    const out = [];
    for (let ox = rx + rw - aw * s; ox <= rx; ox += 1 / f1) for (let oy = ry + rh - ah * s; oy <= ry; oy += 1 / f1) out.push([ox, oy]);
    return out;
  });
  if (!best) return null;
  // 2./3. refine around the best match at higher resolution
  for (const [f, sStep, sSpan, oSpan] of [[0.12, 0.004, 0.025, 40], [0.3, 0.001, 0.005, 8]]) {
    const b = best;
    best = await search(f, range(b.s * (1 - sSpan), b.s * (1 + sSpan), b.s * sStep), (s) => {
      // keep the art center fixed while the scale changes, then jitter the offset
      const cx = b.ox + (aw * b.s) / 2 - (aw * s) / 2, cy = b.oy + (ah * b.s) / 2 - (ah * s) / 2;
      const out = [];
      for (let dx = -oSpan; dx <= oSpan; dx += 1 / f) for (let dy = -oSpan; dy <= oSpan; dy += 1 / f) out.push([cx + dx, cy + dy]);
      return out;
    }) || b;
  }
  return { x: best.ox / W, y: best.oy / H, scale: best.s, score: +best.score.toFixed(3) };
}
