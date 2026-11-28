import { test } from 'node:test';
import assert from 'node:assert/strict';
import { artFileName } from '../src/services/export-service.js';
import { rulesText, renderFooter, toRenderText, needsArt, applyPatch, withArt, downloadName, summary } from '../src/domain/card.js';

test('rules text joins oracle and flavor', () => {
  assert.equal(rulesText({ oracle: ' Flying ', flavor: ' Up. ' }), 'Flying{flavor}Up.');
  assert.equal(rulesText({ oracle: 'Flying', flavor: '  ' }), 'Flying');
  assert.equal(rulesText({}), '');
});

test('footer: defaults fill empty fields, off means none', () => {
  const f = renderFooter({ footer: { set: 'ABC', year: '', number: null } });
  assert.equal(f.set, 'ABC'); assert.equal(f.year, String(new Date().getFullYear())); assert.equal(f.rarity, 'C'); assert.equal(f.language, 'EN');
  assert.equal('number' in f, false);
  assert.equal(renderFooter({ footerOn: false, footer: { set: 'ABC' } }), null);
  assert.equal(toRenderText({ footer: { artist: 'Jo' } }).artist, 'Jo');
});

test('needs art: opened from an image without its original art', () => {
  assert.equal(needsArt({}), false);
  assert.equal(needsArt({ sourceId: 's' }), true);
  assert.equal(needsArt({ sourceId: 's', artId: 'c', cropId: 'c' }), true);
  assert.equal(needsArt({ sourceId: 's', artId: 'a', cropId: 'c' }), false);
  assert.equal(summary('id', { sourceId: 's', name: 'X' }, 'u').needsArt, true);
});

test('bulk patch changes only given fields and does not mutate', () => {
  const card = { name: 'X', template: 'regular', footerOn: false, footer: { set: 'OLD', note: 'n' } };
  const next = applyPatch(card, { template: 'borderless', setSymbolId: '', footer: { set: 'NEW', number: 7 } });
  assert.deepEqual(next, { name: 'X', template: 'borderless', setSymbolId: null, footerOn: true, footer: { set: 'NEW', note: 'n', number: '7' } });
  assert.equal(card.footer.set, 'OLD');
  assert.throws(() => applyPatch(card, { template: 'weird' }), /unknown template/);
  assert.deepEqual(applyPatch(card, {}), { ...card, footer: { ...card.footer } });
});

test('library art on a card resets the adjustment', () => {
  const c = withArt({ name: 'X', artScale: 2, artOffsetX: 5 }, { id: 'a.png', name: 'a', width: 1, height: 2 });
  assert.deepEqual(c, { name: 'X', artId: 'a.png', artName: 'a', artInfo: { width: 1, height: 2 }, artMode: 'match', artScale: 1, artOffsetX: 0, artOffsetY: 0 });
});

test('download names are safe and unique', () => {
  const used = new Set();
  assert.equal(downloadName({ name: 'Fire / Ice' }, used), 'Fire _ Ice.png');
  assert.equal(downloadName({ name: 'fire / ice' }, used), 'fire _ ice (2).png');
  const art = new Set();
  assert.equal(artFileName({ id: `${'a'.repeat(32)}.jpg`, name: 'Forest: Dusk.jpeg' }, art), 'Forest_ Dusk.jpg');
  assert.equal(artFileName({ id: `${'b'.repeat(32)}.jpg`, name: 'forest: dusk.png' }, art), 'forest_ dusk (2).jpg');
  assert.equal(artFileName({ id: `${'c'.repeat(32)}.png`, name: '' }, art), 'art.png');
  assert.equal(downloadName({}, used), 'card.png');
});
