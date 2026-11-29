// Build a compact copy of Card Conjurer with only what the generator uses: the creator page and its scripts, fonts,
// mana symbols, and the frame images of the M15 regular, borderless and token packs (every color, legendary crowns,
// P/T boxes, holo stamps). The full checkout is ~8 GB (5.6 GB of it git history); the compact copy is ~70 MB and is
// enough for rendering, the Studio's symbol picker and OCR symbol matching.
// Usage: node tools/compact-cardconjurer.js [--from ../cardconjurer] [--to ../cardconjurer-compact]
//        node tools/compact-cardconjurer.js --list [--from dir]   print the paths used, as git sparse-checkout patterns
//        (CI fetches only these: first without the frame packs present, then again once js/ is checked out).
// Re-running replaces the target folder. After adding a template (src/domain/templates.js), add its pack's
// frame folders to DIRS below.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from '../src/config.js';
import { TEMPLATES } from '../src/domain/templates.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('compact', { plain: true });
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : args[i + 1]; };
const from = path.resolve(opt('--from', path.join(ROOT, '..', 'cardconjurer')));
const to = path.resolve(opt('--to', path.join(ROOT, '..', 'cardconjurer-compact')));

// Whole folders: page code, fonts (all are loaded up front), mana symbols (the Studio and OCR use every one), and the
// frame folders autoFrame builds paths into for the two packs.
const DIRS = [
  'core', 'creator', 'css', 'js', 'fonts', 'img/manaSymbols',
  'img/frames/m15/regular', 'img/frames/m15/crowns', 'img/frames/m15/innerCrowns',
  'img/frames/m15/borderless', 'img/frames/m15/holoStamps',
  'img/frames/m15/nyx', // enchantment creatures and enchantment artifacts (Theros-style starry frame)
];
// Single files the page loads at start-up (found by tracing every request during renders).
const FILES = [
  'index.html', 'README.md',
  'img/black.png', 'img/blank.png', 'img/blankThumb.png', 'img/blackThumb.png', 'img/lowpolyBackground.svg',
  'img/samples/sample1.png', 'img/samples/sample2.png', 'img/samples/sample3.png',
  'img/frames/cornerCutout.png', 'img/frames/maskMiddleThird.png', 'img/frames/maskRightHalf.png', 'img/frames/serial.png',
];

const list = args.includes('--list');
if (!list && !fs.existsSync(path.join(from, 'creator', 'index.html'))) { log.error(`No Card Conjurer checkout at ${from}`); process.exit(1); }
if (path.relative(from, to) === '' || !path.relative(from, to).startsWith('..')) { log.error('--to must be outside --from'); process.exit(1); }

// Every image a used frame pack references directly (packs may point into other folders, e.g. genericShowcase).
const packFiles = Object.values(TEMPLATES).flatMap((t) => (t.sizes ? t.sizes.map((x) => x.pack) : [t.pack])).flatMap((pack) => {
  const file = path.join(from, 'js/frames', `pack${pack}.js`);
  if (list && !fs.existsSync(file)) return [];
  return [...fs.readFileSync(file, 'utf8').matchAll(/['"`]\/(img\/[^'"`$]+\.(?:png|svg|jpg))['"`]/g)].map((m) => m[1])
    .filter((f) => !(f.startsWith('img/frames/token/') && (f.includes('/nyx/') || /\/snow\.png$/.test(f)))); // token frames are picked by color only (no Nyx / snow)
});

if (list) { // non-cone sparse-checkout patterns: folders end with "/", thumbnails are matched by a wildcard
  const pats = [...DIRS.map((d) => `/${d}/`), ...FILES.map((f) => `/${f}`), ...packFiles.flatMap((f) => [`/${f}`, `/${f.replace(/\.png$/, 'Thumb.png')}`])];
  process.stdout.write([...new Set(pats)].join('\n') + '\n');
  process.exit(0);
}

fs.rmSync(to, { recursive: true, force: true });
const copy = (rel) => {
  const src = path.join(from, rel);
  if (!fs.existsSync(src)) { log.warn(`missing in source: ${rel}`); return; }
  fs.cpSync(src, path.join(to, rel), { recursive: true });
};
DIRS.forEach(copy);
[...new Set([...FILES, ...packFiles])].forEach(copy);
// Thumbnails sit next to the frames that the creator lists.
for (const rel of packFiles) { const thumb = rel.replace(/\.png$/, 'Thumb.png'); if (fs.existsSync(path.join(from, thumb))) copy(thumb); }

// Czech and Turkish letters (ř ě ž č ť ď ň ů ğ ş İ …): MPlantin (rules text) draws them blank, Beleren (name, type
// line, artist, P/T) and Gotham (collector line) lack them. tools/patch-card-fonts.py (Python with fontTools) adds them
// from each font's own accents. Without it the compact copy still works, but such text loses or mismatches letters.
const fonts = ['mplantin.ttf', 'mplantin-i.ttf', 'beleren-b.ttf', 'beleren-bsc.ttf', 'gotham-medium.ttf'].map((f) => path.join(to, 'fonts', f));
const patched = spawnSync(process.platform === 'win32' ? 'python' : 'python3', [path.join(ROOT, 'tools', 'patch-card-fonts.py'), ...fonts], { encoding: 'utf8' });
if (patched.status === 0) log.info(patched.stdout.trim().split('\n').join('; '));
else log.warn('could not add the Czech and Turkish letters to the card fonts: run "pip install fonttools" and build again', { error: (patched.stderr || patched.error?.message || '').trim().split('\n').pop() });

const size = (dir) => fs.readdirSync(dir, { withFileTypes: true, recursive: true })
  .filter((e) => e.isFile()).reduce((n, e) => n + fs.statSync(path.join(e.parentPath, e.name)).size, 0);
log.info(`Compact Card Conjurer written to ${to} (${(size(to) / 1e6).toFixed(1)} MB).`);
