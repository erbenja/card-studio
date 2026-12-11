// The card pack: the built-in renderer's frames, masks, mana symbols and fonts, built from Card Conjurer by
// tools/build-card-pack.js. Checked against what the layout module's frame picking can return, what the golden baseline
// drew, and (while it is still here) the Card Conjurer folder it was built from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { CC_ROOT } from '../src/config.js';
import { readCardPack, packFile, pickableFrameImages, pickableMasks, maskRegions, CARD_IMAGES } from '../src/renderers/card-pack.js';
import { footerLines } from '../src/domain/card-layout.js';
import { mapLimit } from '../src/util/pool.js';
import { textHelpText } from '../ui/text-help.js';

const pack = readCardPack();
const noCardConjurer = !fs.existsSync(path.join(CC_ROOT, 'img')) && 'no Card Conjurer folder to compare with';
const inPack = (src) => !!packFile(pack, src) && fs.existsSync(packFile(pack, src));

test('every frame and mask the frame picking can return for the five templates is in the pack', () => {
  const images = pickableFrameImages();
  assert.ok(images.size > 100, `only ${images.size} frame images walked`);
  const absent = [...images].filter((src) => !inPack(src) && !pack.missing.includes(src));
  assert.deepEqual(absent, []);
});

test('only images Card Conjurer lacks too are left out: inner crowns it asks for with no style, and colorless and land Nyx ones', () => {
  const crown = (x) => `/img/frames/m15/innerCrowns/m15InnerCrown${x}.png`;
  const noStyle = ['W', 'U', 'B', 'R', 'G'].map((c) => `${c}undefined`);
  assert.deepEqual([...pack.missing].sort(), ['CNyx', 'LNyx', ...noStyle].map(crown).sort());
  if (!noCardConjurer) for (const src of pack.missing) assert.ok(!fs.existsSync(path.join(CC_ROOT, src)), src);
});

test('the frame picking walk reaches every kind of frame part', () => {
  const images = pickableFrameImages();
  for (const src of [
    '/img/frames/m15/regular/m15FrameW.png', '/img/frames/m15/nyx/m15FrameGNyx.png', '/img/frames/m15/regular/m15PTV.png',
    '/img/frames/m15/regular/lw.png', '/img/frames/m15/crowns/m15CrownM.png', '/img/frames/m15/crowns/m15CrownUFloating.png',
    '/img/frames/m15/crowns/m15CrownFloatingOutline.png', '/img/frames/m15/innerCrowns/m15InnerCrownBNyx.png',
    '/img/frames/m15/borderless/m15GenericShowcaseFrameC.png', '/img/frames/m15/borderless/pt/a.png',
    '/img/frames/m15/genericShowcase/m15GenericShowcaseMaskPinline.png', '/img/frames/m15/regular/m15MaskRules.png',
    '/img/frames/maskRightHalf.png', '/img/black.png',
    '/img/frames/m15/holoStamps/m15HoloStampR.png', '/img/frames/m15/holoStamps/gray.png', '/img/frames/m15/holoStamps/stamp.png',
    '/img/frames/token/m15/regular/g.png', '/img/frames/token/regular/tokenFrameLRegular.png', '/img/frames/token/short/tokenFrameUShort.png',
    '/img/frames/token/tall/tokenFrameBTall.png', '/img/frames/token/textless/tokenFrameMTextless.png',
    '/img/frames/token/textless-borderless/tokenFrameATextless.png',
  ]) assert.ok(images.has(src), src);
});

test('every frame the golden baseline drew is in the pack', () => {
  const facts = JSON.parse(fs.readFileSync(new URL('./golden/facts.json', import.meta.url), 'utf8'));
  const srcs = new Set(Object.values(facts).flatMap((f) => f.frames.map((x) => x.src)));
  assert.ok(srcs.size > 20);
  assert.deepEqual([...srcs].filter((src) => !inPack(src)), []);
});

test('the fonts the cards draw with, and every font the text help offers for {font…}, are in the pack', () => {
  const footer = footerLines({ rarity: 'R', number: '1', set: 'X', artist: 'A', year: '2026' });
  const offered = textHelpText().split('## Font names for {font…}\n')[1].split('\n')[0].replace(/\.$/, '').split(', ').map((f) => f.split(' ')[0]);
  assert.ok(offered.length >= 15, offered.join());
  const families = new Set(['belerenb', 'belerenbsc', 'mplantin', 'mplantini', ...Object.values(footer).map((l) => l.font), ...offered,
    'neosansitalic', 'gillsansbold']); // {i} on neosans and {bold} on gillsans switch to these
  for (const family of families) {
    assert.ok(pack.fonts[family], family);
    assert.ok(fs.statSync(path.join(pack.dir, pack.fonts[family])).size > 3_000, family);
  }
});

test('every mana symbol is in the pack', { skip: noCardConjurer }, () => {
  const dir = path.join(CC_ROOT, 'img', 'manaSymbols');
  const all = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => '/' + path.relative(CC_ROOT, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
  assert.ok(all.length > 100);
  assert.deepEqual(all.filter((src) => !inPack(src)), []);
});

test('every image in the pack decodes to the same pixels as its Card Conjurer source', { skip: noCardConjurer, timeout: 300_000 }, async () => {
  const raw = async (file) => { const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true }); return { data, info: [info.width, info.height, info.channels, info.depth] }; };
  const differ = await mapLimit(Object.keys(pack.images).filter((src) => !src.endsWith('.svg')), 8, async (src) => {
    const [a, b] = await Promise.all([raw(path.join(CC_ROOT, src)), raw(packFile(pack, src))]);
    return a.data.equals(b.data) && String(a.info) === String(b.info) ? null : src;
  });
  assert.deepEqual(differ.filter(Boolean), []);
});

test('the images every card is drawn with are in the pack', () => {
  assert.deepEqual(CARD_IMAGES.filter((src) => !inPack(src)), []);
});

test('every mask has its regions, and they hold every pixel the mask doesn\'t leave transparent', async () => {
  const masks = [...pickableMasks()].filter((src) => !pack.missing.includes(src));
  assert.ok(masks.length >= 8, masks.join());
  assert.deepEqual(masks.filter((src) => !pack.maskRegions[src]), []);
  for (const src of masks) {
    const { data, info } = await sharp(packFile(pack, src)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const rects = pack.maskRegions[src];
    const sx = 2010 / info.width, sy = 2814 / info.height;
    const inside = (x, y) => rects.some(([rx, ry, w, h]) => x >= rx && x < rx + w && y >= ry && y < ry + h);
    let outside = 0;
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] && !(inside(Math.floor(x * sx), Math.floor(y * sy)) && inside(Math.ceil((x + 1) * sx) - 1, Math.ceil((y + 1) * sy) - 1))) outside++;
    }
    assert.equal(outside, 0, `${src}: ${outside} px outside its regions`);
    assert.deepEqual(maskRegions(data, info.width, info.height), rects, `${src}: regions as the pack tool works them out`);
  }
});

test('mask regions: bands of rows, split at wide gaps, joined down, grown a little', () => {
  // a 64×32 mask, card-sized 2010×2814 when drawn: two blocks in the top band, one row-spanning bar below
  const w = 64, h = 32, rgba = new Uint8Array(w * h * 4);
  const fill = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgba[(y * w + x) * 4 + 3] = 255; };
  fill(0, 0, 4, 16); fill(40, 0, 44, 16); fill(0, 16, 4, 32);
  const sx = 2010 / w, sy = 2814 / h;
  assert.deepEqual(maskRegions(rgba, w, h), [
    [0, 0, Math.ceil(4 * sx) + 2, 2814], // the left column: two bands joined, down to the card's edge
    [Math.floor(40 * sx) - 2, 0, Math.ceil(44 * sx) + 2 - (Math.floor(40 * sx) - 2), Math.ceil(16 * sy) + 2],
  ]);
});
