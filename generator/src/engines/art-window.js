// Art placement helpers. A placement is {x, y, scale}: the art's top-left corner as card fractions and
// scale = card px (2010 wide) per art px — the format placeArt() returns and render() accepts.
import sharp from 'sharp';
import { TEMPLATES, CARD_SIZE } from '../domain/templates.js';

const [W, H] = CARD_SIZE;

/** The frame's art window in card px (same bounds Card Conjurer's frame pack uses). */
export function artWindow(template) {
  const b = TEMPLATES[template].artBounds;
  return { x: b.x * W, y: b.y * H, w: b.width * W, h: b.height * H };
}

/** Placement that covers the art window, centered — what Card Conjurer's autoFitArt does. */
export function fitPlacement(template, aw, ah) {
  const win = artWindow(template);
  const scale = Math.max(win.w / aw, win.h / ah);
  return { x: (win.x + (win.w - aw * scale) / 2) / W, y: (win.y + (win.h - ah * scale) / 2) / H, scale };
}

/**
 * Apply a user adjustment: zoom by `zoom` around the art window's center (what is in the middle of the
 * window stays there), then shift by dx/dy card px.
 */
export function adjustPlacement(template, p, { zoom = 1, dx = 0, dy = 0 } = {}) {
  const win = artWindow(template);
  const cx = win.x + win.w / 2, cy = win.y + win.h / 2;
  const x = cx - (cx - p.x * W) * zoom + dx, y = cy - (cy - p.y * H) * zoom + dy;
  return { x: x / W, y: y / H, scale: p.scale * zoom };
}

/**
 * The user adjustment ({zoom, dx, dy}, as adjustPlacement takes it) that puts art of aw×ah at placement `p` when
 * applied to the plain fit: the inverse of adjustPlacement(fitPlacement(…)). Used to keep art where it is when a
 * card stops being matched to its original image.
 */
export function adjustmentFor(template, p, aw, ah) {
  const win = artWindow(template), fit = fitPlacement(template, aw, ah);
  const cx = win.x + win.w / 2, cy = win.y + win.h / 2, zoom = p.scale / fit.scale;
  return { zoom, dx: p.x * W - cx + (cx - fit.x * W) * zoom, dy: p.y * H - cy + (cy - fit.y * H) * zoom };
}

/** Edges of the art window the placed art leaves uncovered, e.g. ["12px left", "40px bottom"]. */
export function artGaps(template, p, aw, ah) {
  const win = artWindow(template);
  const x0 = p.x * W, y0 = p.y * H, sw = aw * p.scale, sh = ah * p.scale;
  return [[x0 - win.x, 'left'], [y0 - win.y, 'top'], [win.x + win.w - (x0 + sw), 'right'], [win.y + win.h - (y0 + sh), 'bottom']]
    .filter(([g]) => g > 2).map(([g, side]) => `${Math.round(g)}px ${side}`);
}

/**
 * Placed hi-res art may not reach every edge of the art window (e.g. the source card showed a slightly
 * different crop). Compose the art window at final resolution with the source card underneath and the
 * scaled hi-res art on top, so the re-render has no empty strips.
 * @returns {Promise<{artFile, placement, gaps: string[]}>} what to render with; gaps lists the filled edges
 */
export async function fillArtWindow({ source, artFile, template, placement, outFile }) {
  const m = await sharp(artFile).metadata();
  const gaps = artGaps(template, placement, m.width, m.height);
  if (!gaps.length) return { artFile, placement, gaps };
  const aw = artWindow(template);
  const win = { x: Math.round(aw.x), y: Math.round(aw.y), w: Math.round(aw.w), h: Math.round(aw.h) };
  const x0 = Math.round(placement.x * W), y0 = Math.round(placement.y * H);
  const sw = Math.round(m.width * placement.scale), sh = Math.round(m.height * placement.scale);
  const under = await sharp(source).rotate().resize(W, H, { fit: 'fill' })
    .extract({ left: win.x, top: win.y, width: win.w, height: win.h }).toBuffer();
  const vis = { left: Math.max(win.x, x0), top: Math.max(win.y, y0) };
  vis.width = Math.min(win.x + win.w, x0 + sw) - vis.left; vis.height = Math.min(win.y + win.h, y0 + sh) - vis.top;
  const layers = [];
  if (vis.width > 0 && vis.height > 0) {
    const over = await sharp(artFile).rotate().resize(sw, sh, { fit: 'fill', kernel: 'lanczos3' })
      .extract({ left: vis.left - x0, top: vis.top - y0, width: vis.width, height: vis.height }).toBuffer();
    layers.push({ input: over, left: vis.left - win.x, top: vis.top - win.y });
  }
  await sharp(under).composite(layers).png().toFile(outFile);
  return { artFile: outFile, placement: { x: win.x / W, y: win.y / H, scale: 1 }, gaps };
}
