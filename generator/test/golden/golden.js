// The golden baseline: how a golden card (cards.js) is rendered, what of the result is compared, and where the
// committed baseline lives. Used by the conformance suite (test/golden.test.js) and the tool that regenerates the
// baseline (tools/golden.js).
//   facts.json: the layout facts of every golden card, by id (see factsOf)
//   refs/<id>.webp: its render at half size, lossless
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { CARD_SIZE } from '../../src/domain/templates.js';
import { ROOT } from '../../src/config.js';

export const GOLDEN_DIR = path.dirname(fileURLToPath(import.meta.url));
export const FACTS_FILE = path.join(GOLDEN_DIR, 'facts.json');
export const REFS_DIR = path.join(GOLDEN_DIR, 'refs');
/** The art of the golden cards (unless a card says otherwise). */
export const GOLDEN_ART = path.join(GOLDEN_DIR, 'art.png');
const HALF = CARD_SIZE.map((n) => Math.round(n / 2));

/**
 * How much the pixels of a render may differ from the reference (it must stay under this): the mean difference per channel (0–255) over the
 * half-size RGBA image. Anti-aliasing and font rasterizing differences between canvases stay well under it; a frame,
 * art or text in the wrong place goes over.
 */
export const PIXEL_TOLERANCE = 1.5;

/** Render a golden card through a renderer (the Renderer contract). → {facts, png}. */
export async function renderGolden(renderer, g) {
  const png = await renderer.render(g.card, {
    template: g.template,
    artPath: g.art === null ? null : (g.art || GOLDEN_ART),
    setSymbolPath: g.setSymbol ? path.resolve(ROOT, g.setSymbol) : null, // relative to generator/
    artPlacement: g.artPlacement || null,
  });
  return { facts: factsOf(png), png };
}

/**
 * The layout facts of a render, as the baseline keeps them: what the layout decided (name fit, P/T avoided, full-art
 * token box, dropped text) and the frames and text boxes drawn. nameFit is kept to two decimals: text measuring differs
 * a little between canvases.
 */
export function factsOf(png) {
  return JSON.parse(JSON.stringify({
    nameFit: Math.round(png.nameFit * 100) / 100,
    ptAvoided: !!png.ptAvoided,
    tokenText: png.tokenText ?? null,
    textDropped: !!png.textDropped,
    ...png.layoutFacts,
  }));
}

/** The committed baseline: {facts: by id, reference(id): its WebP file}. */
export function readBaseline() {
  return { facts: JSON.parse(fs.readFileSync(FACTS_FILE, 'utf8')), reference: (id) => path.join(REFS_DIR, `${id}.webp`) };
}

/** A render at half size, lossless WebP (exact: transparent pixels keep their color too). */
export const halfSizeWebp = (png) => sharp(png).resize(...HALF).webp({ lossless: true, exact: true, effort: 6 }).toBuffer();

const rawRgba = (input) => sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

/**
 * How much a render differs from a reference: the mean per-channel difference (0–255) at half size. A render that is
 * not 2010×2814 differs by 255.
 */
export async function pixelDiff(png, referenceFile) {
  const { width, height } = await sharp(png).metadata();
  if (width !== CARD_SIZE[0] || height !== CARD_SIZE[1]) return 255;
  const [a, b] = await Promise.all([rawRgba(await sharp(png).resize(...HALF).png({ compressionLevel: 0 }).toBuffer()), rawRgba(referenceFile)]);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) return 255;
  let sum = 0;
  for (let i = 0; i < a.data.length; i++) sum += Math.abs(a.data[i] - b.data[i]);
  return sum / a.data.length;
}
