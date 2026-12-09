// The SQLite store: cards, art library, image blobs, persistence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { createStore } from '../src/data/index.js';

test('sqlite store', async (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'store-sqlite-'));
  const config = loadConfig([], { WORKSPACE: ws });
  for (const d of Object.values(config.dirs)) fs.mkdirSync(d, { recursive: true });
  const store = await createStore(config);
  t.after(() => { store.close(); fs.rmSync(ws, { recursive: true, force: true }); });

  await t.test('cards: put / get / list newest first / delete', async () => {
    assert.equal(await store.cards.get('aaaaaaaaaaaaaaaa'), null);
    await store.cards.put('aaaaaaaaaaaaaaaa', { name: 'Old', artId: null }, '2026-01-01T00:00:00.000Z');
    await store.cards.put('bbbbbbbbbbbbbbbb', { name: 'New', sourceId: 'x', footer: { set: 'ABC' } }, '2026-02-01T00:00:00.000Z');
    assert.deepEqual(await store.cards.get('bbbbbbbbbbbbbbbb'), { card: { name: 'New', sourceId: 'x', footer: { set: 'ABC' } }, updated: '2026-02-01T00:00:00.000Z', renderVersion: null, renderSymbol: null });
    assert.deepEqual((await store.cards.list()).map((c) => c.id), ['bbbbbbbbbbbbbbbb', 'aaaaaaaaaaaaaaaa']);
    const updated = await store.cards.put('aaaaaaaaaaaaaaaa', { name: 'Old, edited' });
    assert.match(updated, /^\d{4}-\d\d-\d\dT/);
    assert.equal((await store.cards.list())[0].card.name, 'Old, edited');
    await store.cards.delete('aaaaaaaaaaaaaaaa');
    await store.cards.delete('aaaaaaaaaaaaaaaa'); // deleting twice is fine
    assert.deepEqual((await store.cards.list()).map((c) => c.id), ['bbbbbbbbbbbbbbbb']);
  });

  await t.test('art: add / get / findByHash / list newest first / remove', async () => {
    const a = { id: `${'1'.repeat(32)}.png`, name: 'a.png', width: 10, height: 20, hash: 'h1', added: '2026-01-01T00:00:00.000Z' };
    const b = { id: `${'2'.repeat(32)}.jpg`, name: 'b.jpg', width: 30, height: 40, hash: 'h2', added: '2026-03-01T00:00:00.000Z' };
    await store.art.add(a); await store.art.add(b);
    assert.deepEqual(await store.art.get(a.id), a);
    assert.deepEqual(await store.art.findByHash('h2'), b);
    assert.equal(await store.art.findByHash('nope'), null);
    assert.deepEqual((await store.art.list()).map((i) => i.id), [b.id, a.id]);
    assert.equal((await store.art.rename(b.id, 'Renamed art')).name, 'Renamed art');
    assert.equal((await store.art.get(b.id)).name, 'Renamed art');
    assert.equal(await store.art.rename('nope', 'x'), null);
    await store.art.remove(a.id);
    assert.equal(await store.art.get(a.id), null);
    assert.deepEqual((await store.art.list()).map((i) => i.id), [b.id]);
  });

  await t.test('blobs: validated keys, write / read / delete', async () => {
    const { uploads, cardImages } = store.blobs;
    const id = await uploads.put(Buffer.from('x'), '.png');
    assert.match(id, /^[a-f0-9]{32}\.png$/);
    assert.equal((await uploads.read(id)).toString(), 'x');
    uploads.delete(id);
    assert.equal(uploads.exists(id), false);
    assert.throws(() => uploads.path('../secret.png'), /bad file id/);
    assert.throws(() => cardImages.path('aaaaaaaaaaaaaaaa.json'), /bad card id/);
  });

  await t.test('records survive reopening', async () => {
    const again = await createStore(config);
    assert.equal((await again.cards.list()).length, 1);
    assert.equal((await again.art.list()).length, 1);
    again.close();
  });
});
