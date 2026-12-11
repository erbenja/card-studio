// Re-render cards from a results JSON (from extract.js) with the card renderer, pairing each card with
// full-resolution art from a directory when available.
//
// Usage: node cli/render.js <results.json> [--art <dir>] [--out <dir>] [--template regular|borderless] [--no-fallback] [--jobs N]
//                         [--renderer NAME] [--set CODE] [--rarity C|U|R|M|S] [--year YYYY] [--language EN] [--artist NAME] [--note TEXT]
//                         [--copyright TEXT] [--number auto] [--set-symbol <image>] [--no-footer] [--autofit]
//
// Art position: hi-res art is placed exactly where it sits on the source card (scale + offset found by image
// matching, saved as "artPlacement" in rendered.json; set "artPlacement" on a card to override). Parts of the
// art window the hi-res art doesn't reach (art file cropped tighter than on the source) are filled from the
// source card, so nothing shifts. Falls back to
// fitting the frame's art window when there is no source image, the match is poor, or with --autofit.
//
// Footer + set symbol: each card's "footer" ({rarity, number, set, language, artist, year, note, copyright}, read
// from the source by extract.js, editable) is drawn below the text box. The flags above override those fields
// for all cards; missing ones default to the current year, EN, rarity C. --number auto numbers cards 0001, 0002…
// Set symbol: the card's "setSymbol" image, else --set-symbol, else a built-in symbol colored by rarity.
// Rare and mythic cards get the holo stamp. --no-footer turns all of this off.
//
// Frame template: --template forces one for all cards; otherwise each card's "template" field (set by
// extract.js from the source card's border style), defaulting to "regular".
//
// Art pairing, first match wins:
//   1. "art" field on the card in results.json (path relative to results.json, or absolute)
//   2. art file with the same name as the source card image   (01-Ember_Drake.png  -> art/01-Ember_Drake.jpg)
//   3. same name without a leading number                      (01-Ember_Drake.png  -> art/Ember_Drake.webp)
//   4. art file named after the card                           ("Ember Drake"       -> art/ember-drake.png)
//   5. fallback: the art cropped from the source image (low quality) unless --no-fallback
// Names are compared case-insensitively, ignoring spaces and punctuation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { openRenderer } from '../src/renderers/index.js';
import { TEMPLATES, artBox } from '../src/domain/templates.js';
import { footerDefaults } from '../src/domain/card.js';
import { ArtPlacementService } from '../src/services/art-placement-service.js';
import { mapLimit, defaultRenderJobs } from '../src/util/pool.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('render', { plain: true });

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const artDir = opt('--art', null);
const noFallback = flag('--no-fallback');
const jobs = parseInt(opt('--jobs', String(defaultRenderJobs())), 10);
const renderer = opt('--renderer', undefined);
const forceTemplate = opt('--template', null);
const noFooter = flag('--no-footer');
const autofit = flag('--autofit');
const setSymbolArg = opt('--set-symbol', null);
const autoNumber = opt('--number', null) === 'auto';
const footerArgs = Object.fromEntries(['set', 'rarity', 'year', 'language', 'artist', 'note', 'copyright']
  .map((k) => [k, opt(`--${k}`, undefined)]).filter(([, v]) => v !== undefined));
if (forceTemplate && !TEMPLATES[forceTemplate]) { log.error(`Unknown template "${forceTemplate}" (available: ${Object.keys(TEMPLATES).join(', ')})`); process.exit(1); }
const resultsFile = args[0] && path.resolve(args[0]);
const outDir = path.resolve(opt('--out', resultsFile ? path.join(path.dirname(resultsFile), 'rendered') : 'rendered'));
if (!resultsFile) { log.error('Usage: node cli/render.js <results.json> [--art <dir>] [--out <dir>] [--template regular|borderless] [--no-fallback] [--jobs N]'); process.exit(1); }

const base = path.dirname(resultsFile);
const ART_EXT = /\.(png|jpe?g|webp|avif|gif)$/i;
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
      if (artIndex.has(key) && artIndex.get(key) !== f) log.warn(`⚠ art name collision for "${key}": ${path.basename(artIndex.get(key))} vs ${path.basename(f)} (using the first)`);
      else artIndex.set(key, f);
    }
  }
  log.info(`Indexed ${artFiles.length} art files in ${artDir}`);
}

function pairArt(card) {
  if (card.art) {
    const p = path.resolve(base, card.art);
    if (fs.existsSync(p)) return { file: p, kind: 'hi-res', via: 'art field' };
    log.warn(`⚠ ${card.name}: art field points to a missing file: ${card.art}`);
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
// pair art and check sizes up front (cheap, keeps logs and manifest in input order)
const used = new Set();
const work = [];
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-art-'));
const placer = new ArtPlacementService({ tmpDir });
for (const [i, card] of cards.entries()) {
  const art = pairArt(card);
  const template = forceTemplate || card.template || 'regular';
  if (!TEMPLATES[template]) { log.warn(`⚠ ${card.name}: unknown template "${template}", skipped`); continue; }
  const box = artBox(template);
  const notes = [];
  let artPlacement = null, artFile = art.file, renderPlacement = null;
  if (art.file) {
    used.add(art.file);
    const m = await sharp(art.file).metadata();
    const src = card.source && path.resolve(base, card.source);
    if (card.artPlacement) artPlacement = card.artPlacement;
    else if (!autofit && art.kind === 'hi-res' && src && fs.existsSync(src) && template === (card.template || 'regular')) {
      const { placement: found, score } = await placer.findOnSource(src, art.file, template);
      if (found) artPlacement = found;
      else notes.push(`art position not found on the source card (match ${score ?? 'none'}), fitted to the art window`);
    }
    const scale = artPlacement ? artPlacement.scale : Math.max(box[0] / m.width, box[1] / m.height); // autoFit covers the art box
    if (scale > 1.05) notes.push(`art ${m.width}x${m.height} is upscaled ${scale.toFixed(1)}x`);
    if (artPlacement && card.source && fs.existsSync(path.resolve(base, card.source))) {
      const filled = await placer.fillFromSource({ source: path.resolve(base, card.source), artFile: art.file, template, placement: artPlacement, outFile: path.join(tmpDir, `${i}.png`) });
      if (filled.gaps.length) {
        artFile = filled.artFile;
        renderPlacement = filled.placement;
        notes.push(`art doesn't reach the art window edge (${filled.gaps.join(', ')}); filled from the source card`);
      }
    }
  }
  let footer = null, setSymbol = null;
  if (!noFooter) {
    footer = { ...footerDefaults(), ...card.footer, ...footerArgs };
    if (!footer.artist && card.artist) footer.artist = card.artist;
    if (autoNumber && !footer.number) footer.number = String(i + 1).padStart(4, '0');
    setSymbol = card.setSymbol ? path.resolve(base, card.setSymbol) : setSymbolArg && path.resolve(setSymbolArg);
    if (setSymbol && !fs.existsSync(setSymbol)) { log.warn(`⚠ ${card.name}: set symbol not found: ${setSymbol}`); setSymbol = null; }
  }
  const name = (card.source ? stem(card.source) : `${String(i + 1).padStart(2, '0')}-${card.name}`).replace(/[^\w.-]+/g, '_') + '.png';
  work.push({ card: { ...card, footer }, art, artFile, template, notes, name, setSymbol, artPlacement, renderPlacement: renderPlacement || artPlacement });
}
const t0 = performance.now();
const cc = await openRenderer({ renderer, jobs: Math.min(jobs, Math.max(1, work.length)) });
const manifest = await mapLimit(work, cc.jobs, async ({ card, art, artFile, template, notes, name, setSymbol, artPlacement, renderPlacement }) => {
  const t1 = performance.now();
  const png = await cc.render(card, { artPath: artFile, template, setSymbolPath: setSymbol, artPlacement: renderPlacement });
  await fs.promises.writeFile(path.join(outDir, name), png);
  const icon = { 'hi-res': '✓', crop: '~', none: '·' }[art.kind];
  log.info(`${icon} ${name}  [${template}]  art: ${art.kind}${art.file ? ` (${path.basename(art.file)}, ${art.via})` : ''}  (${Math.round(performance.now() - t1)}ms)`);
  notes.forEach((n) => log.info(`    ${n}`));
  return { file: name, name: card.name, source: card.source, template, footer: card.footer, artPlacement, art: art.file && path.relative(outDir, art.file), artKind: art.kind, artVia: art.via, notes };
});
await cc.close();
fs.rmSync(tmpDir, { recursive: true, force: true });
fs.writeFileSync(path.join(outDir, 'rendered.json'), JSON.stringify(manifest, null, 2));

const unused = artFiles.filter((f) => !used.has(f));
const count = (k) => manifest.filter((m) => m.artKind === k).length;
log.info(`\nRendered ${manifest.length} cards to ${outDir} in ${((performance.now() - t0) / 1000).toFixed(1)}s with ${cc.jobs} job(s)  (hi-res art: ${count('hi-res')}, cropped art: ${count('crop')}, none: ${count('none')})`);
if (unused.length) log.info(`Unpaired art files (${unused.length}): ${unused.map((f) => path.basename(f)).join(', ')}`);
