// The card pack: the images and fonts the built-in renderer draws with, and nothing else. tools/build-card-pack.js
// builds it from Card Conjurer; the renderer reads only the pack, never the Card Conjurer folder.
//
// <pack>/manifest.json:
//   images: { src: file }  every image, by the path Card Conjurer serves it at (a frame's src, "/img/…png"), → its
//                          file in the pack (relative); frames and masks are lossless WebP, or the original file when
//                          WebP is not smaller
//   missing: [src]         images frame picking can return that Card Conjurer doesn't have either (it draws nothing)
//   fonts: { family: file } the fonts the cards draw with, by the family name the text engine and its Text tags use
//   maskRegions: { src: [[x, y, width, height]] }  where each mask is not transparent, in card px (maskRegions): the
//                          renderer composes a masked frame only there
import fs from 'node:fs';
import path from 'node:path';
import { CARD_PACK } from '../config.js';
import { TEMPLATES, TOKEN_FRAMES, CARD_SIZE } from '../domain/templates.js';
import { pickFrames, withHoloStamp } from '../domain/card-layout.js';

/**
 * The fonts the cards draw with, by family → Card Conjurer's font file: name and type line, P/T and small caps, rules
 * and flavor text, collector line; and the fonts the Studio's text help offers for {font…} tags, with the files {i}
 * and {bold} switch them to (neosans → neosansitalic, gillsans → gillsansbold).
 */
export const PACK_FONTS = {
  belerenb: 'beleren-b.ttf', belerenbsc: 'beleren-bsc.ttf', mplantin: 'mplantin.ttf', mplantini: 'mplantin-i.ttf', gothammedium: 'gotham-medium.ttf',
  matrix: 'matrix.ttf', matrixb: 'matrix-b.ttf', plantinsemibold: 'plantin-semibold.otf', goudymedieval: 'goudy-medieval.ttf',
  palatino: 'Palatino Font.ttf', souvenir: 'Souvenir-Itc-T-OT-Bold.otf', gillsans: 'Gill Sans Medium.otf', gillsansbold: 'Gill Sans Condensed Bold.otf',
  neosans: 'NeoSansProRegular.OTF', neosansitalic: 'NeoSansProItalic.OTF', invocation: 'Invocation.ttf', phyrexian: 'phy.woff2',
};
/** The cutout that rounds the card's corners. */
export const CORNER_CUTOUT = '/img/frames/cornerCutout.png';
/** Images every card is drawn with, whatever its frames. */
export const CARD_IMAGES = [CORNER_CUTOUT];

/** The fonts Card Conjurer's Czech and Turkish letter patch is for (tools/patch-card-fonts.py). */
export const PATCHED_FONTS = ['belerenb', 'belerenbsc', 'mplantin', 'mplantini', 'gothammedium'];

/** The pack's manifest, with dir: the pack folder. */
export function readCardPack(dir = CARD_PACK) {
  const file = path.join(dir, 'manifest.json');
  if (!fs.existsSync(file)) throw new Error(`no card pack at ${dir}: build it with "npm run build:card-pack"`);
  return { ...JSON.parse(fs.readFileSync(file, 'utf8')), dir };
}

/** The pack file of an image src ("/img/…"), or undefined when the pack doesn't have it. */
export const packFile = (pack, src) => (pack.images[src] ? path.join(pack.dir, pack.images[src]) : undefined);

// ---------- what frame picking can return ----------

const COLORS = ['W', 'U', 'B', 'R', 'G'];
/** Color sequences frame picking tells apart: none, each color, each ordered pair (left/right halves), 3, 4 and 5 colors. */
const SEQUENCES = [[], ...COLORS.map((c) => [c]), ...COLORS.flatMap((a) => COLORS.filter((b) => b !== a).map((b) => [a, b])),
  ['W', 'U', 'B'], ['B', 'R', 'G'], ['W', 'U', 'B', 'R'], COLORS];
const cost = (seq, hybrid) => (hybrid && seq.length > 1 ? `{${seq[0]}/${seq[1]}}${seq.slice(2).map((c) => `{${c}}`).join('')}` : seq.map((c) => `{${c}}`).join(''));
const TYPES = ['Creature', 'Instant', 'Artifact', 'Artifact Creature', 'Artifact — Vehicle', 'Enchantment Creature', 'Enchantment Artifact', 'Land',
  'Enchantment Artifact Land']
  .flatMap((t) => [t, `Legendary ${t}`]);

/** Every card frame picking tells apart, per template: (card, template, Card Conjurer frame pack) to pick frames for. */
function* frameOptions() {
  for (const [template, tpl] of Object.entries(TEMPLATES)) {
    const framePacks = tpl.sizes ? tpl.sizes.map((s) => s.pack) : [tpl.pack]; // Card Conjurer frame packs
    for (const holoStamp of ['', 'design']) {
      if (tpl.token) {
        for (const tokenColor of Object.keys(TOKEN_FRAMES)) for (const pt of ['', '1/1']) for (const framePack of framePacks) yield [{ tokenColor, pt, holoStamp }, template, framePack];
        continue;
      }
      for (const type of TYPES) for (const seq of SEQUENCES) for (const hybrid of [false, true]) for (const pt of ['', '2/2']) {
        // lands take their colors from the mana they add; the cost only makes them hybrid
        const land = type.includes('Land');
        const card = { type, pt, holoStamp, mana: land ? (hybrid ? '{W/U}' : '') : cost(seq, hybrid), rules: land && seq.length ? `{T}: Add ${cost(seq)}.` : '' };
        for (const framePack of framePacks) yield [card, template, framePack];
      }
      // lands that add any color, and fetch lands
      for (const rules of ['{T}: Add one mana of any color.', 'Search your library for a basic land card.']) yield [{ type: 'Land', rules, holoStamp }, template, tpl.pack];
    }
  }
}

/** Every image src frame picking can return for the templates: {images: frames and masks, holo stamps included, masks}. */
function walkFrames() {
  const images = new Set(), masks = new Set();
  for (const [card, template, framePack] of frameOptions()) {
    for (const f of withHoloStamp(pickFrames(card, template, framePack), card, template)) {
      images.add(f.src);
      for (const m of f.masks || []) { images.add(m.src); masks.add(m.src); }
    }
  }
  return { images, masks };
}

/** Every image src (frames and their masks, holo stamps included) frame picking can return for the templates. */
export const pickableFrameImages = () => walkFrames().images;
/** Every mask frame picking can return for the templates. */
export const pickableMasks = () => walkFrames().masks;

// ---------- mask regions ----------

/** Rows per band and the widest gap kept inside one rectangle, in the mask's own px. */
const BAND = 16, GAP = 16;

/**
 * Where a mask is not transparent, as rectangles [x, y, width, height] in card px: the mask drawn over the whole card
 * covers nothing outside them. Bands of rows, each split where the mask has a wide transparent gap, then grown a
 * little for the smoothing of the mask's scaling. rgba: the mask's pixels (width × height × 4).
 */
export function maskRegions(rgba, width, height) {
  const [W, H] = CARD_SIZE, sx = W / width, sy = H / height;
  const rects = [];
  for (let y0 = 0; y0 < height; y0 += BAND) {
    const y1 = Math.min(height, y0 + BAND);
    const covered = new Uint8Array(width);
    for (let y = y0; y < y1; y++) for (let x = 0; x < width; x++) if (rgba[(y * width + x) * 4 + 3]) covered[x] = 1;
    for (let x = 0; x < width;) {
      if (!covered[x]) { x++; continue; }
      let end = x, gap = 0;
      for (let k = x; k < width && gap < GAP; k++) { if (covered[k]) { end = k; gap = 0; } else gap++; }
      const rx = Math.max(0, Math.floor(x * sx) - 2), ry = Math.max(0, Math.floor(y0 * sy) - 2);
      const r = [rx, ry, Math.min(W, Math.ceil((end + 1) * sx) + 2) - rx, Math.min(H, Math.ceil(y1 * sy) + 2) - ry];
      // the band above with the same columns: grow it down instead
      const above = rects.find((a) => a[0] === r[0] && a[2] === r[2] && a[1] + a[3] >= r[1] && a[1] < r[1]);
      if (above) above[3] = r[1] + r[3] - above[1]; else rects.push(r);
      x = end + 1;
    }
  }
  return rects;
}
