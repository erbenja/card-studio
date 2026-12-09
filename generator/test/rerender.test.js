// Re-rendering cards after an update: render versions in the store, what counts as outdated, the changes shown, the
// background run, and that a save during a re-render wins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { loadConfig } from '../src/config.js';
import { createStore } from '../src/data/index.js';
import { CardService } from '../src/services/card-service.js';
import { RerenderService } from '../src/services/rerender-service.js';
import { RenderService } from '../src/services/render-service.js';
import { compareVersions } from '../src/util/version.js';
import { startStudio } from '../server/app.js';

const A = 'aaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbb', C = 'cccccccccccccccc';

test('compareVersions', () => {
  assert.ok(compareVersions('1.10.0', '1.9.3') > 0);
  assert.equal(compareVersions('1.1.0', '1.1.0'), 0);
  assert.ok(compareVersions(null, '0.0.1') < 0);
  assert.ok(compareVersions('1.0', '1.0.1') < 0);
});

test('re-render cards made with an older version', async (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rerender-'));
  const config = loadConfig([], { WORKSPACE: ws });
  for (const d of Object.values(config.dirs)) fs.mkdirSync(d, { recursive: true });
  const store = await createStore(config);
  t.after(() => { store.close(); fs.rmSync(ws, { recursive: true, force: true }); });

  const png = await sharp({ create: { width: 20, height: 28, channels: 4, background: '#fff' } }).png().toBuffer();
  let renders = 0, gate = null;
  const renderer = { render: async () => { renders++; if (gate) await gate; return { png, notes: [] }; } };
  const cards = new CardService({ cards: store.cards, cardImages: store.blobs.cardImages, renderer, version: '1.2.0' });
  const changesFile = path.join(ws, 'changes.json');
  fs.writeFileSync(changesFile, JSON.stringify({ unreleased: ['not yet'], '1.3.0': ['future'], '1.2.0': ['new frames'], '1.1.0': ['set symbols'], '1.0.0': ['first'] }));
  const rr = new RerenderService({ cards, version: '1.2.0', changesFile });

  await store.cards.put(A, { name: 'Never versioned' }, '2026-01-01T00:00:00.000Z');          // before versions were kept
  await store.cards.put(B, { name: 'Old' }, '2026-01-02T00:00:00.000Z', '1.0.0');
  await cards.save(C, { name: 'Current' });                                                   // saved now: 1.2.0
  assert.equal((await store.cards.get(C)).renderVersion, '1.2.0');
  await store.cards.put(B, { name: 'Old, art renamed' }, '2026-01-02T00:00:00.000Z');          // a data-only put keeps the version
  assert.equal((await store.cards.get(B)).renderVersion, '1.0.0');

  let st = await rr.status();
  assert.equal(st.outdated, 2);
  assert.equal(st.since, null); // one card has no version: every listed change up to this version
  assert.deepEqual(st.changes.map((g) => g.version), ['1.2.0', '1.1.0', '1.0.0']);
  assert.deepEqual(rr.changesSince('1.0.0').map((g) => g.version), ['1.2.0', '1.1.0']);

  // a save while its re-render is under way wins: the re-render leaves that card alone
  let open; gate = new Promise((r) => { open = r; });
  await rr.start();
  await new Promise((r) => setTimeout(r, 20));
  const saving = cards.save(B, { name: 'Edited meanwhile' });
  open(); gate = null;
  await saving;
  while ((await rr.status()).job.running) await new Promise((r) => setTimeout(r, 20));
  st = await rr.status();
  assert.equal(st.outdated, 0);
  assert.equal(st.job.done, 2);
  assert.equal((await store.cards.get(A)).updated, '2026-01-01T00:00:00.000Z'); // re-rendering is not an edit
  assert.equal((await store.cards.get(B)).card.name, 'Edited meanwhile');
  assert.ok(store.blobs.cardImages.exists(`${A}.png`) && store.blobs.cardImages.exists(`${A}.webp`));
  assert.ok(renders >= 4);

  // only some cards: the others stay old
  await store.cards.setRenderVersion(A, '1.0.0'); await store.cards.setRenderVersion(C, '1.0.0');
  await rr.start([A, 'ffffffffffffffff']);
  while ((await rr.status()).job.running) await new Promise((r) => setTimeout(r, 20));
  assert.equal((await rr.status()).job.total, 1);
  assert.equal((await store.cards.get(A)).renderVersion, '1.2.0');
  assert.equal((await store.cards.get(C)).renderVersion, '1.0.0');
});

test('cards whose saved image shows another symbol than the card shows now are outdated too', async (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rerender-sym-'));
  const config = loadConfig([], { WORKSPACE: ws });
  for (const d of Object.values(config.dirs)) fs.mkdirSync(d, { recursive: true });
  const store = await createStore(config);
  t.after(() => { store.close(); fs.rmSync(ws, { recursive: true, force: true }); });
  let settings = {};
  const symbols = { path: (id) => (id.startsWith('zesty/') ? `/sym/${id}` : null) };
  const engine = { render: async () => Object.assign(await sharp({ create: { width: 20, height: 28, channels: 4, background: '#fff' } }).png().toBuffer(), { nameFit: 1 }) };
  const renderer = new RenderService({ engine, placement: {}, uploads: { path: (id) => `/uploads/${id}` }, symbols, settings: { get: () => settings } });
  const cards = new CardService({ cards: store.cards, cardImages: store.blobs.cardImages, renderer, version: '2.0.0' });
  const rr = new RerenderService({ cards, version: '2.0.0', changesFile: path.join(ws, 'none.json') });
  const card = (name, set, preset) => ({ name, footerOn: true, footer: { rarity: 'R', set }, setSymbolPreset: preset });
  const pals = await cards.save(A, card('Pals', 'ABC', 'zesty/pals'));
  await cards.save(B, card('Slice already', 'ABC', 'zesty/slice'));
  await cards.save(C, card('Other set', 'XYZ', 'zesty/pals'));
  assert.equal((await rr.status()).outdated, 0);

  settings = { assignedSymbols: { ABC: 'zesty/slice' } };
  let st = await rr.status();
  assert.equal(st.outdated, 1); // only the card whose image would change; its own choice equals the Assigned symbol: current
  assert.deepEqual(st.reasons, { version: 0, symbol: 1, unrendered: 0 });
  assert.deepEqual(st.changes, []);
  assert.equal((await store.cards.get(pals.id)).card.setSymbolPreset, 'zesty/pals'); // assigning never writes to cards

  await rr.start();
  while ((await rr.status()).job.running) await new Promise((r) => setTimeout(r, 20));
  assert.equal((await rr.status()).outdated, 0); // current again after the re-render

  settings = {}; // the assignment removed: the card shows its own choice again
  assert.deepEqual((await rr.status()).reasons, { version: 0, symbol: 1, unrendered: 0 });

  // cards rendered before images recorded their symbol count as outdated, and the reasons are counted separately
  await store.cards.put(C, card('Never recorded', 'XYZ', 'zesty/pals'), '2026-01-01T00:00:00.000Z', '1.0.0');
  await store.cards.put('dddddddddddddddd', card('No symbol recorded', 'XYZ', 'zesty/pals'), '2026-01-01T00:00:00.000Z');
  st = await rr.status();
  assert.deepEqual(st.reasons, { version: 2, symbol: 3, unrendered: 0 });
  assert.equal(st.outdated, 3);

  // after a symbol change only the cards showing an old symbol are queued: a card only made with another version waits
  await store.cards.put(B, card('Old version, right symbol', 'ABC', 'zesty/slice'), '2026-01-03T00:00:00.000Z', '1.0.0', 'setSymbol:zesty/slice');
  st = await rr.start(null, { reason: 'symbol' });
  assert.equal(st.job.total, 3);
  while ((await rr.status()).job.running) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual((await rr.status()).reasons, { version: 1, symbol: 0, unrendered: 0 });
});

test('cards someone waits for jump the queue', async (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rerender-q-'));
  const config = loadConfig([], { WORKSPACE: ws });
  for (const d of Object.values(config.dirs)) fs.mkdirSync(d, { recursive: true });
  const store = await createStore(config);
  t.after(() => { store.close(); fs.rmSync(ws, { recursive: true, force: true }); });
  const png = await sharp({ create: { width: 20, height: 28, channels: 4, background: '#fff' } }).png().toBuffer();
  const order = [];
  const renderer = { render: async (card, { background } = {}) => { order.push(`${card.name}${background ? '' : '!'}`); await new Promise((r) => setTimeout(r, 30)); return { png, notes: [] }; } };
  const cards = new CardService({ cards: store.cards, cardImages: store.blobs.cardImages, renderer, version: '2.0.0' });
  const rr = new RerenderService({ cards, version: '2.0.0', changesFile: path.join(ws, 'none.json') });
  const ids = Array.from({ length: 8 }, (_, i) => String(i).repeat(16));
  for (const [i, id] of ids.entries()) await store.cards.put(id, { name: `c${i}` }, `2026-01-0${i + 1}T00:00:00.000Z`, '1.0.0');

  await rr.start();                                    // newest first: c7, c6, … c0
  await new Promise((r) => setTimeout(r, 10));         // c7 is being rendered
  const st = await rr.start([ids[0], ids[1]], { urgent: true });
  assert.equal(st.pending, 2);
  assert.equal(st.job.total, 8);                       // already queued: not counted twice
  while ((await rr.status()).job.running) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(order.slice(0, 3), ['c7', 'c0!', 'c1!']); // the waited-for cards come right after the current one
  assert.equal(order.length, 8);
  assert.equal((await rr.status(ids)).pending, 0);
  assert.equal((await rr.status()).outdated, 0);
});

test('a render the editor made of an old card becomes its image', async (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'store-render-'));
  const config = loadConfig([], { WORKSPACE: ws });
  for (const d of Object.values(config.dirs)) fs.mkdirSync(d, { recursive: true });
  const store = await createStore(config);
  t.after(() => { store.close(); fs.rmSync(ws, { recursive: true, force: true }); });
  const cards = new CardService({ cards: store.cards, cardImages: store.blobs.cardImages, renderer: null, version: '2.0.0' });
  const full = await sharp({ create: { width: 2010, height: 2814, channels: 3, background: '#123' } }).png().toBuffer();
  const small = await sharp({ create: { width: 20, height: 28, channels: 3, background: '#123' } }).png().toBuffer();
  await store.cards.put(A, { name: 'Old' }, '2026-01-01T00:00:00.000Z', '1.0.0');

  await assert.rejects(cards.storeRender(A, small, '2026-01-01T00:00:00.000Z'), /full-size/);
  await assert.rejects(cards.storeRender(A, Buffer.from('nope'), '2026-01-01T00:00:00.000Z'), /not an image/);
  assert.equal(await cards.storeRender(A, full, '2025-12-31T00:00:00.000Z'), 'changed'); // saved since it was opened
  assert.equal((await store.cards.get(A)).renderVersion, '1.0.0');
  assert.equal(await cards.storeRender(A, full, '2026-01-01T00:00:00.000Z'), 'ok');
  const rec = await store.cards.get(A);
  assert.equal(rec.renderVersion, '2.0.0');
  assert.equal(rec.updated, '2026-01-01T00:00:00.000Z'); // not an edit
  assert.ok(store.blobs.cardImages.exists(`${A}.png`) && store.blobs.cardImages.exists(`${A}.webp`));
  assert.equal(await cards.storeRender(A, full, '2026-01-01T00:00:00.000Z'), 'current');
});

test('background renders wait while the user renders', async () => {
  const order = [];
  let release;
  const engine = { render: async (c) => { order.push(c.name); if (c.name === 'user') await new Promise((r) => { release = r; }); return Object.assign(Buffer.alloc(1), { nameFit: 1 }); } };
  const r = new RenderService({ engine, placement: null, uploads: null });
  const user = r.render({ name: 'user', template: 'regular' });
  const bg = r.render({ name: 'background', template: 'regular' }, { background: true });
  await new Promise((res) => setTimeout(res, 300));
  assert.deepEqual(order, ['user']); // the background one waits for the user's render
  release(); await user; await bg;
  assert.deepEqual(order, ['user', 'background']);
});

test('a patch saves without rendering: the card is out of date and the job re-renders it', async (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rerender-patch-'));
  const config = loadConfig([], { WORKSPACE: ws });
  for (const d of Object.values(config.dirs)) fs.mkdirSync(d, { recursive: true });
  const store = await createStore(config);
  t.after(() => { store.close(); fs.rmSync(ws, { recursive: true, force: true }); });
  const png = await sharp({ create: { width: 20, height: 28, channels: 4, background: '#fff' } }).png().toBuffer();
  const rendered = [];
  let gate = null;
  const renderer = { render: async (card) => { rendered.push(card.name); if (gate) await gate; return { png, notes: [] }; } };
  const changesFile = path.join(ws, 'changes.json');
  fs.writeFileSync(changesFile, JSON.stringify({ '2.0.0': ['new frames'], '1.0.0': ['first'] }));
  let rr = null; // a patched card is queued for the background re-render job
  const cards = new CardService({ cards: store.cards, cardImages: store.blobs.cardImages, renderer, version: '2.0.0', onUnrendered: (id) => rr.start([id]) });
  rr = new RerenderService({ cards, version: '2.0.0', changesFile });
  await cards.save(A, { name: 'Bolt' });
  await cards.save(B, { name: 'Shock' });
  rendered.length = 0;

  let open; gate = new Promise((r) => { open = r; });
  await cards.patch(A, { name: 'Lightning Bolt' });
  assert.equal((await cards.get(A)).card.name, 'Lightning Bolt'); // saved at once
  let st = await rr.status();
  assert.equal(st.outdated, 1);
  assert.deepEqual(st.reasons, { version: 0, symbol: 0, unrendered: 1 }); // not "made with an older version"
  assert.deepEqual(st.changes, []);                                       // so no rendering changes to list
  assert.deepEqual(st.waiting, [A]); // queued or being rendered: the Library shows "Re-rendering…"

  await new Promise((r) => setTimeout(r, 20)); // its re-render is under way
  await cards.patch(A, { name: 'Bolt of Lightning' }); // patched again meanwhile: rendered once more, with the new data
  open(); gate = null;
  while ((await rr.status()).job.running) await new Promise((r) => setTimeout(r, 20));
  st = await rr.status();
  assert.equal(st.outdated, 0);
  assert.deepEqual(st.waiting, []);
  assert.deepEqual(rendered, ['Lightning Bolt', 'Bolt of Lightning']);
});

test('cards saved without rendering are re-rendered after the Studio restarts, without asking', async (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rerender-restart-'));
  // one hook, the Studio closed first: node runs after hooks in the order they were added and skips the rest when one
  // throws, and Windows can't delete the workspace while the Studio holds its files (the open server then kept the
  // test process alive for ever)
  let studio = null;
  t.after(async () => {
    await studio?.close();
    fs.rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const config = loadConfig(['--port', '0'], { WORKSPACE: ws });
  const rendered = [];
  const engine = { jobs: 1, render: async (card) => { rendered.push(card.name); return Object.assign(await sharp({ create: { width: 20, height: 28, channels: 4, background: '#fff' } }).png().toBuffer(), { nameFit: 1 }); } };

  // the last run quit before its job got to these cards: one patched (unrendered), one only made with an older version
  studio = await startStudio({ config, engine });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await (await fetch(`${studio.url}/api/rerender`)).json()).job, null); // nothing to re-render: no job
  await studio.store.cards.put(A, { name: 'Patched' }, '2026-01-01T00:00:00.000Z', '1.0.0');
  await studio.store.cards.markUnrendered(A);
  await studio.store.cards.put(B, { name: 'Older version' }, '2026-01-02T00:00:00.000Z', '1.0.0');
  await studio.close(); studio = null;
  assert.deepEqual(rendered, []);

  studio = await startStudio({ config, engine });
  const status = async () => (await fetch(`${studio.url}/api/rerender`)).json();
  let st = await status();
  for (let i = 0; !st.job && i < 100; i++) { await new Promise((r) => setTimeout(r, 20)); st = await status(); }
  assert.ok(st.job, 'a job was started at start-up');
  while ((st = await status()).job.running) await new Promise((r) => setTimeout(r, 20));
  assert.equal(st.job.total, 1);
  assert.deepEqual(rendered, ['Patched']);                                   // the patched card only
  assert.equal(st.reasons.unrendered, 0);
  assert.equal(st.reasons.version, 1); // the card made with an older version waits for the user
});
