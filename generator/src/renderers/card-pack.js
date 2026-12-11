// The card pack: the images and fonts the built-in renderer draws with, and nothing else. tools/build-card-pack.js
// builds it from Card Conjurer; the renderer reads only the pack, never the Card Conjurer folder.
//
// <pack>/manifest.json:
//   images: { src: file }  every image, by the path Card Conjurer serves it at (a frame's src, "/img/…png"), → its
//                          file in the pack (relative); frames and masks are lossless WebP, or the original file when
//                          WebP is not smaller
//   missing: [src]         images frame picking can return that Card Conjurer doesn't have either (it draws nothing)
//   fonts: { family: file } the fonts the cards draw with, by the family name the text engine and its Text tags use
import fs from 'node:fs';
import path from 'node:path';
import { CARD_PACK } from '../config.js';
import { TEMPLATES, TOKEN_FRAMES } from '../domain/templates.js';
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

/** Every image src (frames and their masks, holo stamps included) frame picking can return for the templates. */
export function pickableFrameImages() {
  const srcs = new Set();
  for (const [card, template, framePack] of frameOptions()) {
    for (const f of withHoloStamp(pickFrames(card, template, framePack), card, template)) {
      srcs.add(f.src);
      for (const m of f.masks || []) srcs.add(m.src);
    }
  }
  return srcs;
}
