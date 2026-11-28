// Render test cards through a running Card Studio and save one strip of the same crop from each, for checking layout
// changes by eye (or before/after with --compare).
//
// Usage (from generator/, Studio running on a COPY of the workspace, e.g. node server/main.js --port 4391 --workspace /tmp/ws):
//   node ../.claude/skills/mtg-card-layout/scripts/render-crops.mjs --port 4391 --cases cases.json --region rules --out strip.png
//   [--save-dir dir]   also keep each full PNG (<dir>/<i>.png) for byte comparisons (cmp before/after)
// cases.json: [{ "label": "long name", "card": { name, mana, type, oracle, flavor, pt, template, rarity? , footer? } }, ...]
// Regions (card px on 2010×2814): title, type, rules, ptbox, footer, art, full.
// Prints each case's X-Render-Notes and X-Render-Layout (nameFit, ptAvoided, per-phase ms).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const sharp = createRequire(path.resolve('package.json'))('sharp'); // run from generator/
const REGIONS = {
  title: { left: 0, top: 60, width: 2010, height: 200 }, type: { left: 0, top: 1500, width: 2010, height: 260 },
  rules: { left: 0, top: 1650, width: 2010, height: 1150 }, ptbox: { left: 1000, top: 2150, width: 1010, height: 650 },
  footer: { left: 0, top: 2560, width: 2010, height: 254 }, art: { left: 0, top: 200, width: 2010, height: 1400 }, full: { left: 0, top: 0, width: 2010, height: 2814 },
};
const region = REGIONS[args.region || 'full'];
if (!region || !args.cases || !args.out) { console.error('needs --cases file.json --out strip.png [--region ' + Object.keys(REGIONS).join('|') + '] [--port 4391]'); process.exit(2); }
const cases = JSON.parse(fs.readFileSync(args.cases, 'utf8'));
const base = `http://127.0.0.1:${args.port || 4391}`, tileW = Math.min(1000, region.width / 2), scale = tileW / region.width, tileH = Math.round(region.height * scale);
if (args['save-dir']) fs.mkdirSync(args['save-dir'], { recursive: true });
const tiles = [];
for (const [i, { label = `case ${i}`, card }] of cases.entries()) {
  const full = { template: 'regular', artMode: 'fit', artScale: 1, artOffsetX: 0, artOffsetY: 0, footerOn: true, footer: { year: '2026' }, ...card };
  const res = await fetch(`${base}/api/render`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ card: full }) });
  if (!res.ok) { console.log(`${label}: HTTP ${res.status} ${await res.text()}`); continue; }
  const notes = JSON.parse(decodeURIComponent(res.headers.get('X-Render-Notes') || '%5B%5D'));
  const layout = JSON.parse(res.headers.get('X-Render-Layout') || '{}');
  console.log(`${label}: ${res.headers.get('X-Render-Ms')} ms | nameFit ${layout.nameFit ?? '-'} | ptAvoided ${layout.ptAvoided ?? '-'}${notes.length ? ` | notes: ${notes.join(' / ')}` : ''}`);
  const png = Buffer.from(await res.arrayBuffer());
  if (args['save-dir']) fs.writeFileSync(path.join(args['save-dir'], `${i}.png`), png);
  tiles.push({ input: await sharp(png).extract(region).resize(Math.round(tileW)).png().toBuffer(), left: 0, top: tiles.length * tileH });
}
await sharp({ create: { width: Math.round(tileW), height: Math.max(1, tiles.length * tileH), channels: 3, background: '#fff' } }).composite(tiles).png().toFile(args.out);
console.log(`→ ${args.out} (${tiles.length} rows, top to bottom in case order)`);
