// End-to-end: Remembered values are recorded when a card is saved or changed, the one-time fill from saved cards, and
// merged when a settings file is imported.
// Starts the Studio on a temporary workspace (renders with Card Conjurer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, longTestSkip } from './studio-helper.js';

const card = (name, footer) => ({ name, mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'C', ...footer } });

test('Remembered values: recorded on save and on a change, codes upper case on the card, one-time fill, merged on settings import', { skip: longTestSkip, timeout: 180_000 }, async (t) => {
  const studio = await startStudio();
  t.after(studio.stop);
  const { json } = studio;
  const save = async (c, id) => { const r = await json('/api/cards', { method: 'POST', body: { id, card: c } }); assert.equal(r.status, 200); return r.body.id; };
  const remembered = async () => (await json('/api/settings')).body.rememberedValues;
  const footer = async (id) => (await json(`/api/cards/${id}`)).body.card.footer;

  // a workspace without cards: empty lists
  assert.deepEqual(await remembered(), { set: [], language: [], artist: [], copyright: [] });

  // saved from the editor (or an OCR import): values go to the top, Set code and Language upper case on the card too
  const one = await save(card('One', { set: 'abc', language: 'en', artist: ' John Avon ', copyright: '© Me' }));
  assert.deepEqual(await remembered(), { set: ['ABC'], language: ['EN'], artist: ['John Avon'], copyright: ['© Me'] });
  assert.equal((await footer(one)).set, 'ABC');
  assert.equal((await footer(one)).language, 'EN');

  // changed through bulk Edit, a Table cell or a CSV import
  assert.equal((await json(`/api/cards/${one}/patch`, { method: 'POST', body: { footer: { set: 'xyz', artist: 'Rebecca Guay' } } })).status, 200);
  assert.deepEqual(await remembered(), { set: ['XYZ', 'ABC'], language: ['EN'], artist: ['Rebecca Guay', 'John Avon'], copyright: ['© Me'] });
  assert.equal((await footer(one)).set, 'XYZ');

  // the one-time fill: a workspace whose lists were never filled takes them from its saved cards, newest first
  const two = await save(card('Two', { set: 'new', language: 'de' }));
  assert.equal((await json('/api/settings', { method: 'POST', body: { rememberedValues: null, rememberedValuesFilled: null } })).status, 200);
  assert.deepEqual(await remembered(), { set: ['NEW', 'XYZ'], language: ['DE', 'EN'], artist: ['Rebecca Guay'], copyright: ['© Me'] });
  assert.equal((await footer(two)).set, 'NEW');

  // …and never again, even when the lists are empty
  assert.equal((await json('/api/settings', { method: 'POST', body: { rememberedValues: { set: [], language: [], artist: [], copyright: [] } } })).status, 200);
  assert.deepEqual(await remembered(), { set: [], language: [], artist: [], copyright: [] });
  await save(card('Three', { set: 'qqq' }));
  assert.deepEqual(await remembered(), { set: ['QQQ'], language: [], artist: [], copyright: [] });

  // importing a settings file merges its lists into these (ours first), and imports the other settings as before
  const exported = (await json('/api/backup/settings')).body;
  const importFile = (settings) => json('/api/backup/settings', { method: 'POST', body: { ...exported, settings } });
  const imported = await importFile({
    rememberedValues: { set: ['rrr', 'QQQ'], language: ['en'], artist: ['John Avon'], copyright: [] }, rememberedValuesFilled: null, libView: 'grid',
  });
  assert.equal(imported.status, 200);
  assert.deepEqual(imported.body.rememberedValues, { set: ['QQQ', 'RRR'], language: ['EN'], artist: ['John Avon'], copyright: [] });
  assert.equal(imported.body.libView, 'grid');
  assert.equal(imported.body.rememberedValuesFilled, true); // the one-time fill is neither reset…
  assert.deepEqual(await remembered(), { set: ['QQQ', 'RRR'], language: ['EN'], artist: ['John Avon'], copyright: [] }); // …nor run again

  // a file without the lists leaves them unchanged
  assert.equal((await importFile({ libView: 'table' })).status, 200);
  assert.deepEqual(await remembered(), { set: ['QQQ', 'RRR'], language: ['EN'], artist: ['John Avon'], copyright: [] });

  // a workspace never filled is filled from its saved cards first, then the file's values follow
  assert.equal((await json('/api/settings', { method: 'POST', body: { rememberedValues: null, rememberedValuesFilled: null } })).status, 200);
  const merged = (await importFile({ rememberedValues: { set: ['zzz'] } })).body;
  assert.deepEqual(merged.rememberedValues, { set: ['QQQ', 'NEW', 'XYZ', 'ZZZ'], language: ['DE', 'EN'], artist: ['Rebecca Guay'], copyright: ['© Me'] });
  assert.equal(merged.rememberedValuesFilled, true);
});
