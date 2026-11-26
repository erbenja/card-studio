// Re-render cards from a results JSON (from extract.mjs) with Card Conjurer, pairing each card with
// full-resolution art from a directory when available.
//
// Usage: node render.mjs <results.json> [--art <dir>] [--out <dir>] [--no-fallback]
//
// Art pairing, first match wins:
//   1. "art" field on the card in results.json (path relative to results.json, or absolute)
//   2. art file with the same name as the source card image   (01-Ember_Drake.png  -> art/01-Ember_Drake.jpg)
//   3. same name without a leading number                      (01-Ember_Drake.png  -> art/Ember_Drake.webp)
//   4. art file named after the card                           ("Ember Drake"       -> art/ember-drake.png)
//   5. fallback: the art cropped from the source image (low quality) unless --no-fallback
// Names are compared case-insensitively, ignoring spaces and punctuation.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { openCardConjurer } from './lib/cardconjurer.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const artDir = opt('--art', null);
const noFallback = flag('--no-fallback');
const resultsFile = args[0] && path.resolve(args[0]);
const outDir = path.resolve(opt('--out', resultsFile ? path.join(path.dirname(resultsFile), 'rendered') : 'rendered'));
if (!resultsFile) { console.error('Usage: node render.mjs <results.json> [--art <dir>] [--out <dir>] [--no-fallback]'); process.exit(1); }

const base = path.dirname(resultsFile);
const ART_EXT = /\.(png|jpe?g|webp|avif|gif)$/i;
const ART_BOX = [Math.round(2010 * 0.8476), Math.round(2814 * 0.4429)]; // art window of the M15 frame, px
const slug = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
const stripNumber = (s) => s.replace(/^\d+[\s._-]+/, '');
const stem = (f) => path.basename(f, path.extname(f));

// index the art directory (recursively)
const artIndex = new Map();
const artFiles = [];
if (artDir) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (ART_EXT.test(e.name)) artFiles.push(p);
  });
  walk(path.resolve(artDir));
  for (const f of artFiles.sort()) {
    for (const key of new Set([slug(stem(f)), slug(stripNumber(stem(f)))])) {
      if (!key) continue;
      if (artIndex.has(key) && artIndex.get(key) !== f) console.warn(`⚠ art name collision for "${key}": ${path.basename(artIndex.get(key))} vs ${path.basename(f)} (using the first)`);
      else artIndex.set(key, f);
    }
  }
  console.log(`Indexed ${artFiles.length} art files in ${artDir}`);
}

function pairArt(card) {
  if (card.art) {
    const p = path.resolve(base, card.art);
    if (fs.existsSync(p)) return { file: p, kind: 'hi-res', via: 'art field' };
    console.warn(`⚠ ${card.name}: art field points to a missing file: ${card.art}`);
  }
  const src = card.source ? stem(card.source) : '';
  const tries = [[slug(src), 'source file name'], [slug(stripNumber(src)), 'source file name'], [slug(card.name), 'card name']];
  for (const [key, via] of tries) if (key && artIndex.has(key)) return { file: artIndex.get(key), kind: 'hi-res', via };
  if (!noFallback && card.artCrop && fs.existsSync(path.resolve(base, card.artCrop))) {
    return { file: path.resolve(base, card.artCrop), kind: 'crop', via: 'cropped from source image' };
  }
  return { file: null, kind: 'none', via: 'no art' };
}

const cards = JSON.parse(fs.readFileSync(resultsFile, 'utf8')).filter((c) => !c.error);
fs.mkdirSync(outDir, { recursive: true });
const cc = await openCardConjurer();
const used = new Set();
const manifest = [];
for (const [i, card] of cards.entries()) {
  const art = pairArt(card);
  const notes = [];
  if (art.file) {
    used.add(art.file);
    const m = await sharp(art.file).metadata();
    const scale = Math.max(ART_BOX[0] / m.width, ART_BOX[1] / m.height); // autoFit covers the art box
    if (scale > 1.05) notes.push(`art ${m.width}x${m.height} is upscaled ${scale.toFixed(1)}x to fill the ${ART_BOX.join('x')} art box`);
  }
  const png = await cc.render(card, { artPath: art.file });
  const name = (card.source ? stem(card.source) : `${String(i + 1).padStart(2, '0')}-${card.name}`).replace(/[^\w.-]+/g, '_') + '.png';
  fs.writeFileSync(path.join(outDir, name), png);
  manifest.push({ file: name, name: card.name, source: card.source, art: art.file && path.relative(outDir, art.file), artKind: art.kind, artVia: art.via, notes });
  const icon = { 'hi-res': '✓', crop: '~', none: '·' }[art.kind];
  console.log(`${icon} ${name}  art: ${art.kind}${art.file ? ` (${path.basename(art.file)}, ${art.via})` : ''}`);
  notes.forEach((n) => console.log(`    ${n}`));
}
await cc.close();
fs.writeFileSync(path.join(outDir, 'rendered.json'), JSON.stringify(manifest, null, 2));

const unused = artFiles.filter((f) => !used.has(f));
const count = (k) => manifest.filter((m) => m.artKind === k).length;
console.log(`\nRendered ${manifest.length} cards to ${outDir}  (hi-res art: ${count('hi-res')}, cropped art: ${count('crop')}, none: ${count('none')})`);
if (unused.length) console.log(`Unpaired art files (${unused.length}): ${unused.map((f) => path.basename(f)).join(', ')}`);
