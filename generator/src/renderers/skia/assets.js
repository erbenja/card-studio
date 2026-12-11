// What the built-in renderer draws with, read from the card pack only (src/renderers/card-pack.js): images by the
// path Card Conjurer serves them at, decoded once and kept, the mana symbols by code, and the fonts. Runs in a worker.
import fs from 'node:fs';
import { Image, GlobalFonts } from '@napi-rs/canvas';
import path from 'node:path';
import { readCardPack, packFile } from '../card-pack.js';

/**
 * Card Conjurer's mana symbols (its loadManaSymbols calls): [codes, size as [width, height] in symbol heights,
 * matchColor (the symbol takes the text color)]. Files are /img/manaSymbols/<code>.svg, or the name given with .png.
 */
const MANA_SYMBOLS = [
  [['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20',
    'w', 'u', 'b', 'r', 'g', 'c', 'x', 'y', 'z', 't', 'untap', 's', 'oldtap', 'originaltap', 'purple', 'inf', 'alchemy'], [1, 1]],
  [['e', 'a'], [1, 1], true],
  [['wu', 'wb', 'ub', 'ur', 'br', 'bg', 'rg', 'rw', 'gw', 'gu', '2w', '2u', '2b', '2r', '2g', 'wp', 'up', 'bp', 'rp', 'gp', 'p',
    'wup', 'wbp', 'ubp', 'urp', 'brp', 'bgp', 'rgp', 'rwp', 'gwp', 'gup', 'purplew', 'purpleu', 'purpleb', 'purpler', 'purpleg',
    '2purple', 'purplep', 'cw', 'cu', 'cb', 'cr', 'cg'], [1.2, 1.2]],
  [['bar.png', 'whitebar.png'], [1, 1]],
  [['chaos'], [1.2, 1], true],
  [['tk'], [0.8, 1], true],
  [['planeswalker'], [0.6, 1.2], true],
  [['+1', '+2', '+3', '+4', '+5', '+6', '+7', '+8', '+9', '-1', '-2', '-3', '-4', '-5', '-6', '-7', '-8', '-9', '+0'], [1.6, 1], true],
];

/** Decoded images kept per worker (frames are 2010×2814: about 22 MB each once drawn). */
const IMAGE_CACHE = 48;

/** Open the pack: register its fonts and index its mana symbols. → assets {image(src), maskRegion(src), manaSymbol(code), pack}. */
export function openAssets(dir) {
  const pack = readCardPack(dir);
  for (const [family, file] of Object.entries(pack.fonts)) GlobalFonts.registerFromPath(path.join(pack.dir, file), family);
  const images = new Map(); // src → Image, least recently used first

  /** The image at a Card Conjurer path ("/img/…"), from the pack; null for an image Card Conjurer lacks too. */
  function image(src) {
    let img = images.get(src);
    if (img) { images.delete(src); images.set(src, img); return img; }
    const file = packFile(pack, src);
    if (!file) {
      if (pack.missing.includes(src)) return null;
      throw new Error(`the card pack has no image ${src}`);
    }
    img = decode(fs.readFileSync(file), src);
    images.set(src, img);
    if (images.size > IMAGE_CACHE) images.delete(images.keys().next().value);
    return img;
  }

  const symbols = new Map();
  for (const [names, [width, height], matchColor = false] of MANA_SYMBOLS) {
    for (const item of names) {
      const name = item.split('.')[0];
      const src = `/img/manaSymbols/${item.includes('.png') ? item : `${item}.svg`}`;
      symbols.set(name, { name, width, height, matchColor, get image() { return image(src); } });
    }
  }
  /** Where a mask covers anything, as card px rectangles; null when the pack doesn't say (then: the whole card). */
  const maskRegion = (src) => pack.maskRegions?.[src] || null;
  return { pack, image, maskRegion, manaSymbol: (code) => symbols.get(code) };
}

/** An image from its bytes (PNG, WebP, JPEG, SVG…). */
export function decode(buf, what = 'image') {
  const img = new Image();
  let error;
  img.onerror = (e) => { error = e; };
  img.src = buf;
  if (error || !img.width) throw new Error(`could not read ${what}${error ? `: ${error.message || error}` : ''}`);
  return img;
}
