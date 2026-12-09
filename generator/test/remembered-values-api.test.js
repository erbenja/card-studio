// End-to-end: Remembered values are recorded when a card is saved or changed, and the one-time fill from saved cards.
// Starts the Studio on a temporary workspace (renders with Card Conjurer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio } from './studio-helper.js';

const card = (name, footer) => ({ name, mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'C', ...footer } });

test('Remembered values: recorded on save and on a change, codes upper case on the card, one-time fill', { timeout: 180_000 }, async (t) => {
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
});
