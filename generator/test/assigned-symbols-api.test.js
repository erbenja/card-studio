// End-to-end: Assigned symbols (GLOSSARY.md). Kept in the settings, applied to every card of the Set when it renders
// (the card keeps its own choice), the old "setDefaultSymbols" key migrated on start and on settings import, and
// deleting an uploaded Theme removes the assignments that use its symbols.
// Starts the Studio on a temporary workspace (renders with Card Conjurer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, longTestSkip } from './studio-helper.js';

const card = (set, setSymbolPreset) => ({ name: 'Bolt', mana: '{R}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'R', set }, setSymbolPreset });
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="red"/></svg>');

test('Assigned symbols: migrated on start, applied when rendering, kept off the cards, imported, removed with their Theme', { skip: longTestSkip, timeout: 180_000 }, async (t) => {
  const studio = await startStudio({ settings: { setDefaultSymbols: { ABC: 'zesty/wedge' }, libView: 'table' } });
  t.after(studio.stop);
  const { json } = studio;
  const settings = async () => (await json('/api/settings')).body;
  const rerender = async () => (await json('/api/rerender')).body;
  const renderPng = async (c) => { const r = await json('/api/render', { method: 'POST', body: { card: c } }); assert.equal(r.status, 200); return r.body; };

  // an older workspace's Set default symbols become Assigned symbols
  let s = await settings();
  assert.deepEqual(s.assignedSymbols, { ABC: 'zesty/wedge' });
  assert.equal(s.setDefaultSymbols, undefined);
  assert.equal(s.libView, 'table');

  // a card in the assigned Set renders with the Assigned symbol, whatever it chose, and keeps its own choice
  const own = card('ABC', 'zesty/zest-z');
  const assignedPng = await renderPng(own);
  const saved = await json('/api/cards', { method: 'POST', body: { card: own } });
  assert.equal(saved.status, 200);
  assert.equal((await json(`/api/cards/${saved.body.id}`)).body.card.setSymbolPreset, 'zesty/zest-z');
  assert.deepEqual((await rerender()).reasons, { version: 0, symbol: 0, unrendered: 0 });

  // removing the assignment: the card shows its own choice again, so its saved image shows an old symbol
  assert.equal((await json('/api/settings', { method: 'POST', body: { assignedSymbols: null } })).status, 200);
  assert.ok(assignedPng.equals(await renderPng(card('ABC', 'zesty/wedge')))); // it was drawn with the Assigned symbol
  assert.ok(!assignedPng.equals(await renderPng(own)));
  assert.deepEqual((await rerender()).reasons, { version: 0, symbol: 1, unrendered: 0 });
  assert.equal((await json('/api/cards')).body[0].symbolOutdated, true); // the library knows which cards
  assert.equal((await json(`/api/cards/${saved.body.id}`)).body.symbolOutdated, true); // and so does the editor

  // a settings file from an older version: its Set default symbols are imported as Assigned symbols
  const exported = (await json('/api/backup/settings')).body;
  const imported = await json('/api/backup/settings', { method: 'POST', body: { ...exported, settings: { setDefaultSymbols: { ABC: 'zesty/wedge' } } } });
  assert.equal(imported.status, 200);
  assert.deepEqual(imported.body.assignedSymbols, { ABC: 'zesty/wedge' });
  assert.equal(imported.body.setDefaultSymbols, undefined);
  assert.deepEqual((await rerender()).reasons, { version: 0, symbol: 0, unrendered: 0 }); // the saved image shows that symbol already

  // deleting an uploaded Theme removes the assignments that use its symbols
  assert.equal((await json('/api/set-symbols/upload?set=My%20Theme&name=crown-r.svg', { method: 'POST', body: SVG })).status, 200);
  await json('/api/settings', { method: 'POST', body: { assignedSymbols: { ABC: 'zesty/zest-z', DEF: 'my-theme/crown' } } });
  const del = await json('/api/set-symbols/my-theme', { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.deepEqual(del.body, { deleted: 'my-theme', unassigned: ['DEF'] });
  assert.deepEqual((await settings()).assignedSymbols, { ABC: 'zesty/zest-z' });
});
