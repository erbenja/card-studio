// Card Studio: local web UI for creating cards, extracting uploaded card images and re-rendering them.
// Usage: node server.mjs [--port 4300] [--jobs 2]   then open http://127.0.0.1:4300
//
// Everything stays on this machine: uploads, extracted crops and saved cards live in ./workspace.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { openCardConjurer, TEMPLATES, CARD_SIZE, CC_ROOT } from './lib/cardconjurer.mjs';
import { extractCard } from './lib/extract-card.mjs';
import { ocrServer, OCR_BIN } from './lib/ocr.mjs';
import { placeArt } from './lib/place-art.mjs';
import { fillArtWindow, fitPlacement, adjustPlacement, artGaps } from './lib/art-window.mjs';
import { ArtLibrary } from './lib/art-library.mjs';
import { zip } from './lib/zip.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : args[i + 1]; };
const PORT = parseInt(opt('--port', '4300'), 10);
const JOBS = parseInt(opt('--jobs', '2'), 10);

const WS = path.join(here, 'workspace');
const DIRS = { uploads: path.join(WS, 'uploads'), crops: path.join(WS, 'crops'), cards: path.join(WS, 'cards'), tmp: path.join(WS, 'tmp') };
Object.values(DIRS).forEach((d) => fs.mkdirSync(d, { recursive: true }));
const UI = path.join(here, 'ui');
const MAX_UPLOAD = 80 << 20;
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
const STATIC_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', ...IMAGE_TYPES };
const FILE_ID = /^[a-f0-9]{32}\.(png|jpe?g|webp|avif|gif|svg)$/; // uploaded file ids (no paths, no traversal)
const CARD_ID = /^[a-f0-9]{16}$/;

// ---------- engines (started once, kept warm) ----------
console.log('Starting Card Conjurer…');
const cc = await openCardConjurer({ jobs: JOBS });
const ocr = fs.existsSync(OCR_BIN) ? ocrServer() : null;
const placements = new Map(); // `${sourceId}|${artId}|${template}` -> placement (placeArt takes ~1 s)
const library = new ArtLibrary({ uploadsDir: DIRS.uploads, thumbsDir: path.join(WS, 'art-thumbs'), indexFile: path.join(WS, 'art-library.json') });
const libItem = (i) => ({ ...i, url: `/api/file/${i.id}`, thumb: `/api/art/${i.id}/thumb` });

// ---------- helpers ----------
const send = (res, status, body, type = 'application/json; charset=utf-8', headers = {}) => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
};
const fail = (res, status, message) => send(res, status, { error: message });
async function readBody(req, limit = MAX_UPLOAD) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('upload too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
const readJson = async (req) => JSON.parse((await readBody(req, 2 << 20)).toString('utf8') || '{}');
const uploadPath = (id) => { if (!FILE_ID.test(id || '')) throw Object.assign(new Error('bad file id'), { status: 400 }); return path.join(DIRS.uploads, id); };
async function storeUpload(buf, ext) {
  const id = crypto.randomBytes(16).toString('hex') + ext;
  await fs.promises.writeFile(path.join(DIRS.uploads, id), buf);
  const m = await sharp(path.join(DIRS.uploads, id)).metadata().catch(() => null);
  if (!m) { fs.rmSync(path.join(DIRS.uploads, id), { force: true }); throw Object.assign(new Error('not a readable image'), { status: 415 }); }
  return { id, width: m.width, height: m.height, url: `/api/file/${id}` };
}
const artBox = (template) => { const b = TEMPLATES[template].artBounds; return [Math.round(CARD_SIZE[0] * b.width), Math.round(CARD_SIZE[1] * b.height)]; };

/**
 * Card state from the UI -> render() arguments. Card fields: name, mana, type, oracle, flavor, pt, template,
 * artId, artMode ('fit' | 'match'), sourceId, sourceTemplate, footerOn, footer{...}, setSymbolId.
 */
/** Art fields: artId, artMode ('fit' | 'match'), artScale (1 = fit / matched size), artOffsetX/Y (card px). */
async function prepare(card) {
  const template = TEMPLATES[card.template] ? card.template : 'regular';
  const notes = [];
  const rules = (card.oracle || '').trim() + ((card.flavor || '').trim() ? `{flavor}${card.flavor.trim()}` : '');
  const footer = card.footerOn === false ? null
    : { year: String(new Date().getFullYear()), language: 'EN', rarity: 'C', ...Object.fromEntries(Object.entries(card.footer || {}).filter(([, v]) => v !== '' && v != null)) };
  let artPath = card.artId ? uploadPath(card.artId) : null;
  let artPlacement = null;
  if (artPath) {
    const m = await sharp(artPath).metadata();
    const source = card.sourceId ? uploadPath(card.sourceId) : null;
    // base placement: where the art sits on the original card ("match"), else fit to the art window
    let base = null, matched = false;
    if (card.artMode === 'match' && source && card.artId !== card.cropId && template === (card.sourceTemplate || 'regular')) {
      const key = `${card.sourceId}|${card.artId}|${template}`;
      if (!placements.has(key)) placements.set(key, await placeArt(source, artPath, template));
      const p = placements.get(key);
      if (p && p.score >= 0.6) { base = p; matched = true; }
      else notes.push(`Couldn't find this art on the original card (match ${p ? p.score : 'none'}); fitted to the art window instead.`);
    }
    // user adjustment on top: zoom (1 = base size) around the art window center, offset in card px
    const zoom = Math.min(10, Math.max(0.1, Number(card.artScale) || 1));
    const dx = Number(card.artOffsetX) || 0, dy = Number(card.artOffsetY) || 0;
    const adjusted = zoom !== 1 || dx || dy;
    let effScale = fitPlacement(template, m.width, m.height).scale; // card px per art px as rendered
    if (matched || adjusted) {
      artPlacement = adjustPlacement(template, base || fitPlacement(template, m.width, m.height), { zoom, dx, dy });
      effScale = artPlacement.scale;
      if (matched) {
        const filled = await fillArtWindow({ source, artFile: artPath, template, placement: artPlacement, outFile: path.join(DIRS.tmp, `${crypto.randomBytes(8).toString('hex')}.png`) });
        if (filled.gaps.length) { artPath = filled.artFile; artPlacement = filled.placement; notes.push(`Art doesn't reach the art window edge (${filled.gaps.join(', ')}); filled from the original card.`); }
      } else {
        const gaps = artGaps(template, artPlacement, m.width, m.height);
        if (gaps.length) notes.push(`Art doesn't cover the art window (${gaps.join(', ')}); those edges are empty. Scale up or move the art to fill them.`);
      }
    } // otherwise artPlacement stays null and Card Conjurer auto-fits (same result as fitPlacement)
    if (effScale > 1.05) notes.push(`Art is ${m.width}×${m.height}, shown at ${effScale.toFixed(1)}× — upload a larger image for a sharp print.`);
  }
  const setSymbolPath = footer && card.setSymbolId ? uploadPath(card.setSymbolId) : null;
  const c = { name: card.name || '', mana: card.mana || '', type: card.type || '', rules, pt: card.pt || '', artist: footer?.artist || '', footer };
  return { c, opts: { artPath, template, setSymbolPath, artPlacement }, notes };
}
async function renderCard(card) {
  const { c, opts, notes } = await prepare(card);
  const t0 = performance.now();
  const png = await cc.render(c, opts);
  if (opts.artPath && opts.artPath.startsWith(DIRS.tmp)) fs.rmSync(opts.artPath, { force: true });
  return { png, notes, ms: Math.round(performance.now() - t0) };
}

// ---------- saved cards ----------
async function saveCard(id, card) { // render + write png, thumb and json; returns render notes
  const { png, notes } = await renderCard(card);
  await fs.promises.writeFile(cardFile(id, 'png'), png);
  await sharp(png).resize(300).webp({ quality: 80 }).toFile(cardFile(id, 'webp'));
  await fs.promises.writeFile(cardFile(id, 'json'), JSON.stringify({ card, updated: new Date().toISOString() }, null, 2));
  return notes;
}
const cardFile = (id, ext) => { if (!CARD_ID.test(id || '')) throw Object.assign(new Error('bad card id'), { status: 400 }); return path.join(DIRS.cards, `${id}.${ext}`); };
function listCards() {
  return fs.readdirSync(DIRS.cards).filter((f) => f.endsWith('.json')).map((f) => {
    const id = f.slice(0, -5);
    const { card, updated } = JSON.parse(fs.readFileSync(path.join(DIRS.cards, f), 'utf8'));
    const needsArt = !!card.sourceId && (!card.artId || card.artId === card.cropId); // opened from an image, original art not found yet
    return { id, name: card.name, type: card.type, mana: card.mana, updated, needsArt, artId: card.artId || null, thumb: `/api/cards/${id}/thumb` };
  }).sort((a, b) => b.updated.localeCompare(a.updated));
}

// ---------- routes ----------
async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const m = (re) => p.match(re);

  if (req.method === 'GET' && (p === '/' || p.startsWith('/ui/'))) {
    const file = path.join(UI, p === '/' ? 'index.html' : p.slice(4));
    if (!file.startsWith(UI + path.sep) || !fs.existsSync(file)) return fail(res, 404, 'not found');
    return send(res, 200, fs.readFileSync(file), STATIC_TYPES[path.extname(file)] || 'application/octet-stream');
  }
  if (req.method === 'GET' && m(/^\/symbols\/([a-z0-9]+)\.svg$/)) { // Card Conjurer's mana symbols, for the editor
    const file = path.join(CC_ROOT, 'img/manaSymbols', `${m(/^\/symbols\/([a-z0-9]+)\.svg$/)[1]}.svg`);
    if (!fs.existsSync(file)) return fail(res, 404, 'not found');
    return send(res, 200, fs.readFileSync(file), 'image/svg+xml', { 'Cache-Control': 'max-age=86400' });
  }
  if (req.method === 'GET' && p === '/api/config') {
    return send(res, 200, { templates: Object.fromEntries(Object.keys(TEMPLATES).map((t) => [t, { artBox: artBox(t) }])), cardSize: CARD_SIZE, ocr: !!ocr });
  }
  if (req.method === 'POST' && p === '/api/upload') {
    const ext = path.extname(url.searchParams.get('name') || '').toLowerCase();
    if (!IMAGE_TYPES[ext]) return fail(res, 415, `unsupported file type "${ext}" (use PNG, JPG, WebP, AVIF, GIF or SVG)`);
    return send(res, 200, await storeUpload(await readBody(req), ext === '.jpeg' ? '.jpg' : ext));
  }
  if (req.method === 'GET' && m(/^\/api\/file\/([^/]+)$/)) {
    const file = uploadPath(m(/^\/api\/file\/([^/]+)$/)[1]);
    if (!fs.existsSync(file)) return fail(res, 404, 'not found');
    return send(res, 200, fs.readFileSync(file), IMAGE_TYPES[path.extname(file)]);
  }
  if (req.method === 'POST' && p === '/api/extract') {
    if (!ocr) return fail(res, 503, 'OCR helper missing — run "npm run build:ocr"');
    const { id } = await readJson(req);
    const file = uploadPath(id);
    const t0 = performance.now();
    const r = await extractCard(file, { outDir: WS, cropsDir: DIRS.crops, ocr });
    // the art crop becomes an upload of its own so the UI can use / restore it as art
    const cropSrc = path.join(WS, r.artCrop);
    const crop = await storeUpload(await fs.promises.readFile(cropSrc), '.png');
    fs.rmSync(cropSrc, { force: true });
    // find the original art in the art library (the crop above is only a fallback: on full-art cards it includes text boxes)
    const t1 = performance.now();
    const { best, ranked } = library.items.length ? await library.match(file, r.template, r.name) : { best: null, ranked: [] };
    let art = null;
    if (best) {
      placements.set(`${id}|${best.id}|${r.template}`, best.placement); // first render reuses it
      const item = library.get(best.id);
      art = { id: best.id, name: item.name, width: item.width, height: item.height, score: best.score };
    }
    return send(res, 200, {
      card: { name: r.name, mana: r.mana, type: r.type, oracle: r.oracle, flavor: r.flavor, pt: r.pt, template: r.template,
        sourceId: id, sourceTemplate: r.template, artId: art ? art.id : null, cropId: crop.id, artMode: 'match', footerOn: true, footer: r.footer || {} },
      crop, art, librarySize: library.items.length, candidates: ranked.slice(0, 5).map((c) => ({ id: c.id, name: c.name, score: c.score })),
      warnings: r.warnings, ms: Math.round(performance.now() - t0), matchMs: Math.round(performance.now() - t1),
    });
  }
  // ----- art library -----
  if (req.method === 'GET' && p === '/api/art') return send(res, 200, library.list().map(libItem));
  if (req.method === 'POST' && p === '/api/art') {
    const name = url.searchParams.get('name') || 'art.png';
    const ext = path.extname(name).toLowerCase();
    if (!IMAGE_TYPES[ext] || ext === '.svg') return fail(res, 415, `unsupported file type "${ext}" (use PNG, JPG, WebP, AVIF or GIF)`);
    return send(res, 200, libItem(await library.add(await readBody(req), path.basename(name), ext === '.jpeg' ? '.jpg' : ext)));
  }
  if (req.method === 'POST' && p === '/api/art/pair') { // find + verify the original art for a card image
    const { sourceId, template, name } = await readJson(req);
    const tpl = TEMPLATES[template] ? template : 'regular';
    const { best } = await library.match(uploadPath(sourceId), tpl, name);
    if (!best) return send(res, 200, { art: null });
    placements.set(`${sourceId}|${best.id}|${tpl}`, best.placement);
    const item = library.get(best.id);
    return send(res, 200, { art: { id: best.id, name: item.name, width: item.width, height: item.height, score: best.score } });
  }
  if (req.method === 'POST' && p === '/api/art/match') { // rank library art for a card image (fast, no exact placement)
    const { sourceId, template, name } = await readJson(req);
    const { ranked } = await library.match(uploadPath(sourceId), TEMPLATES[template] ? template : 'regular', name, { verify: false });
    return send(res, 200, ranked);
  }
  let am;
  if ((am = m(/^\/api\/art\/([^/]+)(?:\/(thumb))?$/))) {
    const [, id, kind] = am;
    if (!library.get(id)) return fail(res, 404, 'not in the art library');
    if (req.method === 'DELETE' && !kind) { library.remove(id); return send(res, 200, { ok: true }); }
    if (req.method === 'GET' && kind) return send(res, 200, fs.readFileSync(library.thumbPath(id)), 'image/webp', { 'Cache-Control': 'max-age=86400' });
  }
  if (req.method === 'POST' && p === '/api/render') {
    const { card } = await readJson(req);
    const { png, notes, ms } = await renderCard(card);
    return send(res, 200, png, 'image/png', { 'X-Render-Notes': encodeURIComponent(JSON.stringify(notes)), 'X-Render-Ms': String(ms) });
  }
  if (req.method === 'GET' && p === '/api/cards') return send(res, 200, listCards());
  if (req.method === 'POST' && p === '/api/cards') {
    const { id: given, card } = await readJson(req);
    const id = given && CARD_ID.test(given) ? given : crypto.randomBytes(8).toString('hex');
    return send(res, 200, { id, notes: await saveCard(id, card) });
  }
  let pm;
  if (req.method === 'POST' && (pm = m(/^\/api\/cards\/([^/]+)\/pair$/))) { // look for a saved card's original art in the library
    const file = cardFile(pm[1], 'json');
    if (!fs.existsSync(file)) return fail(res, 404, 'not found');
    const { card } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!card.sourceId || !fs.existsSync(uploadPath(card.sourceId))) return fail(res, 400, 'card was not opened from a card image');
    const tpl = TEMPLATES[card.sourceTemplate] ? card.sourceTemplate : 'regular';
    const { best } = library.items.length ? await library.match(uploadPath(card.sourceId), tpl, card.name) : { best: null };
    if (!best) return send(res, 200, { art: null });
    placements.set(`${card.sourceId}|${best.id}|${tpl}`, best.placement);
    const item = library.get(best.id);
    const art = { id: best.id, name: item.name, width: item.width, height: item.height, score: best.score };
    Object.assign(card, { artId: art.id, artName: art.name, artInfo: { width: art.width, height: art.height }, artMode: 'match', artScale: 1, artOffsetX: 0, artOffsetY: 0 });
    await saveCard(pm[1], card);
    return send(res, 200, { art });
  }
  if (req.method === 'POST' && (pm = m(/^\/api\/cards\/([^/]+)\/patch$/))) { // bulk edit: change a few fields, re-render
    const file = cardFile(pm[1], 'json');
    if (!fs.existsSync(file)) return fail(res, 404, 'not found');
    const { card } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const patch = await readJson(req);
    if (patch.template !== undefined) { if (!TEMPLATES[patch.template]) return fail(res, 400, 'unknown template'); card.template = patch.template; }
    if (patch.setSymbolId !== undefined) card.setSymbolId = patch.setSymbolId || null;
    const FOOTER = ['rarity', 'number', 'set', 'language', 'artist', 'year', 'note', 'copyright'];
    for (const k of FOOTER) if (patch.footer?.[k] !== undefined) (card.footer ??= {})[k] = String(patch.footer[k]);
    if (patch.footer && Object.keys(patch.footer).length) card.footerOn = true;
    await saveCard(pm[1], card);
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/cards/zip') { // download several saved cards at once
    const { ids } = await readJson(req);
    if (!Array.isArray(ids) || !ids.length) return fail(res, 400, 'no cards given');
    const used = new Set(), files = [];
    for (const id of ids) {
      const png = cardFile(id, 'png'), json = cardFile(id, 'json');
      if (!fs.existsSync(png) || !fs.existsSync(json)) continue;
      const base = (JSON.parse(fs.readFileSync(json, 'utf8')).card.name || 'card').trim().replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_') || 'card';
      let name = `${base}.png`;
      for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base} (${k}).png`;
      used.add(name.toLowerCase());
      files.push({ name, data: await fs.promises.readFile(png) });
    }
    if (!files.length) return fail(res, 404, 'none of these cards exist');
    return send(res, 200, zip(files), 'application/zip', { 'Content-Disposition': 'attachment; filename="cards.zip"' });
  }
  let cm;
  if ((cm = m(/^\/api\/cards\/([^/]+)(?:\/(png|thumb))?$/))) {
    const [, id, kind] = cm;
    if (req.method === 'DELETE' && !kind) { for (const e of ['json', 'png', 'webp']) fs.rmSync(cardFile(id, e), { force: true }); return send(res, 200, { ok: true }); }
    if (req.method === 'GET') {
      const file = cardFile(id, kind === 'png' ? 'png' : kind === 'thumb' ? 'webp' : 'json');
      if (!fs.existsSync(file)) return fail(res, 404, 'not found');
      if (!kind) return send(res, 200, JSON.parse(fs.readFileSync(file, 'utf8')));
      return send(res, 200, fs.readFileSync(file), kind === 'png' ? 'image/png' : 'image/webp');
    }
  }
  return fail(res, 404, 'not found');
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => {
    console.error(`${req.method} ${req.url}:`, e.message);
    if (!res.headersSent) fail(res, e.status || 500, e.message); else res.end();
  });
});
server.listen(PORT, '127.0.0.1', () => console.log(`Card Studio running at http://127.0.0.1:${PORT}  (${cc.jobs} renderer(s), OCR ${ocr ? 'on' : 'off'})`));
const shutdown = async () => { server.close(); ocr?.close(); await cc.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
