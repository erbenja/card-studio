// Build the built-in renderer's card pack from Card Conjurer: only the frames and masks the templates can pick (found by
// walking the layout module's frame picking, holo stamps included), the images every card is drawn with (CARD_IMAGES),
// every mana symbol (any can appear in rules text), and the fonts the cards draw with. Images are recompressed
// losslessly: each frame becomes a lossless WebP when that is smaller and decodes to exactly the same pixels, else the original is copied. Re-running replaces the pack.
// Usage: node tools/build-card-pack.js [--from <Card Conjurer folder, default CC_ROOT>] [--to <pack, default CARD_PACK>]
//   (npm run build:card-pack). Prints the pack's size against the Card Conjurer folder's.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { ROOT, CC_ROOT, CARD_PACK } from '../src/config.js';
import { PACK_FONTS, PATCHED_FONTS, CARD_IMAGES, pickableFrameImages, pickableMasks, maskRegions } from '../src/renderers/card-pack.js';
import { mapLimit } from '../src/util/pool.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('card-pack', { plain: true });
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : path.resolve(args[i + 1]); };
const from = opt('--from', CC_ROOT), to = opt('--to', CARD_PACK);
if (!fs.existsSync(path.join(from, 'img', 'manaSymbols'))) { log.error(`No Card Conjurer folder at ${from}`); process.exit(1); }
if (!path.relative(from, to).startsWith('..') || !path.relative(to, from).startsWith('..')) { log.error('--to and --from must not contain each other'); process.exit(1); }

const filesIn = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
const srcOf = (file) => '/' + path.relative(from, file).split(path.sep).join('/');
const sizeOf = (dir) => filesIn(dir).reduce((n, f) => n + fs.statSync(f).size, 0);

const frames = [...new Set([...pickableFrameImages(), ...CARD_IMAGES])].sort();
const missing = frames.filter((src) => !fs.existsSync(path.join(from, src)));
const manaSymbols = filesIn(path.join(from, 'img', 'manaSymbols')).map(srcOf).sort();

/** Same pixels, same size, same channels and bit depth. */
const samePixels = async (a, b) => {
  const raw = (x) => sharp(x).raw().toBuffer({ resolveWithObject: true });
  const [ra, rb] = await Promise.all([raw(a), raw(b)]);
  const info = (r) => [r.info.width, r.info.height, r.info.channels, r.info.depth].join();
  return info(ra) === info(rb) && ra.data.equals(rb.data);
};

/** Frame images: lossless WebP when smaller and pixel-identical, else the original. → the pack-relative file. */
async function packImage(src) {
  const source = fs.readFileSync(path.join(from, src));
  let rel = src.slice(1), out = source;
  if (/\.png$/i.test(src)) {
    const webp = await sharp(source).webp({ lossless: true, exact: true, effort: 6 }).toBuffer();
    if (webp.length < source.length) {
      if (await samePixels(source, webp)) { rel = rel.replace(/\.png$/i, '.webp'); out = webp; }
      else log.warn(`kept as PNG, WebP changes its pixels: ${src}`);
    }
  }
  fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
  fs.writeFileSync(path.join(to, rel), out);
  return rel;
}

const started = Date.now();
fs.rmSync(to, { recursive: true, force: true });
const images = {};
const present = [...new Set([...frames.filter((src) => !missing.includes(src)), ...manaSymbols])].sort();
// mana symbols are small and drawn at their own sizes, so they are copied as they are (SVG and PNG)
await mapLimit(present, os.cpus().length, async (src) => {
  if (src.startsWith('/img/manaSymbols/')) {
    fs.mkdirSync(path.dirname(path.join(to, src)), { recursive: true });
    fs.copyFileSync(path.join(from, src), path.join(to, src));
    images[src] = src.slice(1);
  } else images[src] = await packImage(src);
});

const fonts = {};
for (const [family, file] of Object.entries(PACK_FONTS)) {
  fs.mkdirSync(path.join(to, 'fonts'), { recursive: true });
  fs.copyFileSync(path.join(from, 'fonts', file), path.join(to, 'fonts', file));
  fonts[family] = `fonts/${file}`;
}
// Czech and Turkish letters in the card fonts: the same patch the compact Card Conjurer gets (safe to repeat on patched fonts)
const patched = spawnSync(process.platform === 'win32' ? 'python' : 'python3', [path.join(ROOT, 'tools', 'patch-card-fonts.py'), ...PATCHED_FONTS.map((family) => path.join(to, fonts[family]))], { encoding: 'utf8' });
if (patched.status !== 0) log.warn('could not add the Czech and Turkish letters to the card fonts: run "pip install fonttools" and build again', { error: (patched.stderr || patched.error?.message || '').trim().split('\n').pop() });

const sorted = Object.fromEntries(Object.entries(images).sort(([a], [b]) => a.localeCompare(b)));
// where each mask covers anything, so the renderer composes masked frames only there
const regions = {};
for (const src of [...pickableMasks()].filter((m) => images[m]).sort()) {
  const { data, info } = await sharp(path.join(to, images[src])).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  regions[src] = maskRegions(data, info.width, info.height);
}
fs.writeFileSync(path.join(to, 'manifest.json'), JSON.stringify({ images: sorted, missing, fonts, maskRegions: regions }, null, 1) + '\n');

const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
const part = (prefix) => Object.entries(sorted).filter(([src]) => src.startsWith(prefix)).reduce((n, [, f]) => n + fs.statSync(path.join(to, f)).size, 0);
const packSize = sizeOf(to), ccSize = sizeOf(from);
log.info(`Card pack written to ${to} in ${((Date.now() - started) / 1000).toFixed(0)} s`);
log.info(`  frames and masks: ${frames.length - missing.length} images, ${mb(part('/img/') - part('/img/manaSymbols/'))}`
  + (missing.length ? ` (${missing.length} that Card Conjurer lacks too are left out)` : ''));
log.info(`  mana symbols: ${manaSymbols.length} files, ${mb(part('/img/manaSymbols/'))}`);
log.info(`  fonts: ${Object.keys(fonts).length}, ${mb(Object.values(fonts).reduce((n, f) => n + fs.statSync(path.join(to, f)).size, 0))}`);
log.info(`  pack: ${mb(packSize)}, ${Math.round((100 * packSize) / ccSize)}% of the Card Conjurer folder (${mb(ccSize)})`);
