// The built-in renderer (src/renderers/skia/): what only it promises beyond the Renderer contract, which
// test/renderer.test.js and the conformance suite (test/golden.test.js) check for every renderer. It needs no browser.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { openRenderer } from '../src/renderers/index.js';
import { longTestSkip } from './studio-helper.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CARD = { name: 'Aelira, Dawn Marshal', mana: '{2}{W}{W}', type: 'Legendary Creature — Human Knight', rules: 'Vigilance\nOther creatures you control get +1/+1.', pt: '3/4',
  artist: 'Placeholder', footer: { rarity: 'R', number: '0002', set: 'CUS', language: 'EN', artist: 'Placeholder', year: '2026' } };

let renderer;
before(async () => { if (!longTestSkip) renderer = await openRenderer({ renderer: 'skia', jobs: 2 }); });
after(async () => { await renderer?.close(); });

test('it draws the regular template; other templates fail with a clear error', { skip: longTestSkip }, async () => {
  assert.deepEqual(renderer.templates, ['regular']);
  await assert.rejects(renderer.render(CARD, { template: 'borderless' }), /built-in renderer can't draw the "borderless" template yet \(it draws: regular\)/);
  await assert.rejects(renderer.render(CARD, { template: 'nope' }), /unknown template "nope"/);
});

test('a lossless 2010×2814 PNG, with the same image as raw pixels for the thumbnail', { skip: longTestSkip }, async () => {
  const png = await renderer.render(CARD, { template: 'regular' });
  const meta = await sharp(png).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height, meta.channels], ['png', 2010, 2814, 4]);
  assert.deepEqual([png.pixels.width, png.pixels.height, png.pixels.data.length], [2010, 2814, 2010 * 2814 * 4]);
  const decoded = await sharp(png).ensureAlpha().raw().toBuffer();
  assert.ok(decoded.equals(png.pixels.data), 'the raw pixels are the PNG\'s');
  assert.equal(png.pixels.data[3], 0, 'the rounded corner is cut out');
  assert.ok(png.prof.total > 0 && png.prof.encode > 0, 'per-phase times');
});

test('the Card library thumbnail is made from the raw pixels, without decoding the PNG', { skip: longTestSkip }, async () => {
  const { CardService } = await import('../src/services/card-service.js');
  const png = await renderer.render(CARD, { template: 'regular' });
  const written = new Map();
  const service = new CardService({ cardImages: { write: async (k, v) => { written.set(k, v); } } });
  // the PNG bytes broken: only the raw pixels can make the thumbnail
  const broken = Object.assign(Buffer.from('not a png'), { pixels: png.pixels });
  await service.writeImages('x', broken);
  const thumb = await sharp(written.get('x.webp')).metadata();
  assert.deepEqual([thumb.format, thumb.width], ['webp', 300]);
});

test('the main thread stays responsive while cards are drawn (they are drawn in worker threads)', { skip: longTestSkip }, async () => {
  let last = performance.now(), worst = 0;
  const tick = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 5);
  const t0 = performance.now();
  await Promise.all(Array.from({ length: 8 }, (_, i) => renderer.render({ ...CARD, name: `Card ${i}` }, { template: 'regular' })));
  const took = performance.now() - t0;
  clearInterval(tick);
  assert.ok(took > 200, `rendering took long enough to tell (${Math.round(took)} ms)`);
  assert.ok(worst < 100, `the event loop was blocked for ${Math.round(worst)} ms`);
});

test('a card that fails to draw doesn\'t stop the renderer: the next one draws', { skip: longTestSkip }, async () => {
  const r = await openRenderer({ renderer: 'skia', jobs: 1 });
  try {
    await assert.rejects(r.render(CARD, { template: 'regular', artPath: path.join(ROOT, 'package.json') }), /could not read art/);
    const png = await r.render(CARD, { template: 'regular' });
    assert.equal(png.pixels.width, 2010);
  } finally { await r.close(); }
});

test('it reads only the card pack: no Card Conjurer folder and no browser needed', { skip: longTestSkip }, () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'no-cc-'));
  // in a fresh process with Card Conjurer's folder pointed at an empty one, where loading Playwright fails
  const script = `
    import { registerHooks } from 'node:module';
    registerHooks({ resolve(spec, ctx, next) { if (/playwright|electron/.test(spec)) throw new Error('loaded ' + spec); return next(spec, ctx); } });
    const { openRenderer } = await import(${JSON.stringify(new URL('../src/renderers/index.js', import.meta.url).href)});
    const r = await openRenderer({ renderer: 'skia' });
    const png = await r.render(${JSON.stringify(CARD)}, { template: 'regular' });
    await r.close();
    console.log(JSON.stringify({ bytes: png.length, rules: png.layoutFacts.text.rules.lines }));`;
  try {
    const file = path.join(empty, 'render.mjs');
    fs.writeFileSync(file, script);
    const out = spawnSync(process.execPath, [file], { cwd: ROOT, env: { ...process.env, CC_ROOT: empty, CARD_RENDERER: '' }, encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    const res = JSON.parse(out.stdout.trim().split('\n').pop());
    assert.ok(res.bytes > 100_000);
    assert.deepEqual(res.rules, ['Vigilance', 'Other creatures you control get', '+1/+1.']);
  } finally { fs.rmSync(empty, { recursive: true, force: true }); }
});
