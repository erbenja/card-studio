// The card symbol rule (GLOSSARY.md: Assigned symbol, Default symbol): which symbol a card shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardSymbol } from '../src/domain/card-symbol.js';

const card = (set, extra = {}) => ({ name: 'X', footerOn: true, footer: { rarity: 'R', set }, ...extra });
const existing = (...ids) => (id) => ids.includes(id);

test('a Set without an Assigned symbol: the card\'s own Set symbol, else its uploaded image, else the Default symbol, else the star', () => {
  const opts = { defaultSymbol: 'zesty/zest-z', exists: existing('zesty/zest-z', 'zesty/wedge') };
  assert.deepEqual(cardSymbol(card('ABC', { setSymbolPreset: 'zesty/wedge' }), opts), { kind: 'setSymbol', id: 'zesty/wedge' });
  assert.deepEqual(cardSymbol(card('ABC', { setSymbolId: 'abc.png' }), opts), { kind: 'upload', id: 'abc.png' });
  assert.deepEqual(cardSymbol(card('ABC'), opts), { kind: 'setSymbol', id: 'zesty/zest-z' });
  assert.deepEqual(cardSymbol(card('ABC'), {}), { kind: 'star' });
});

test('an Assigned symbol overrides the card\'s own Set symbol and uploaded image, Tokens included; Set codes compared trimmed and in upper case', () => {
  const opts = { assigned: { ABC: 'zesty/wedge' }, defaultSymbol: 'zesty/zest-z', exists: existing('zesty/zest-z', 'zesty/wedge', 'zesty/pals') };
  const assignedAbc = { kind: 'setSymbol', id: 'zesty/wedge', assignedTo: 'ABC' };
  assert.deepEqual(cardSymbol(card('ABC', { setSymbolPreset: 'zesty/pals' }), opts), assignedAbc);
  assert.deepEqual(cardSymbol(card('ABC', { setSymbolId: 'abc.png' }), opts), assignedAbc);
  assert.deepEqual(cardSymbol(card('ABC'), opts), assignedAbc);
  assert.deepEqual(cardSymbol(card('ABC', { template: 'token-full' }), opts), assignedAbc);
  assert.deepEqual(cardSymbol(card(' abc '), opts), assignedAbc);
  assert.deepEqual(cardSymbol(card('XYZ', { setSymbolPreset: 'zesty/pals' }), opts), { kind: 'setSymbol', id: 'zesty/pals' }); // another Set
  assert.deepEqual(cardSymbol(card(''), { ...opts, assigned: { '': 'zesty/wedge' } }), { kind: 'setSymbol', id: 'zesty/zest-z' }); // no Set code: no Set
});

test('deleted Set symbols fall through: an assigned one to the card\'s own choice, an own one to the Default symbol, then the star', () => {
  const assigned = { ABC: 'gone/wedge' };
  assert.deepEqual(cardSymbol(card('ABC', { setSymbolPreset: 'zesty/pals' }), { assigned, exists: existing('zesty/pals') }), { kind: 'setSymbol', id: 'zesty/pals' });
  assert.deepEqual(cardSymbol(card('ABC', { setSymbolPreset: 'gone/pals' }), { assigned, defaultSymbol: 'zesty/zest-z', exists: existing('zesty/zest-z') }), { kind: 'setSymbol', id: 'zesty/zest-z' });
  assert.deepEqual(cardSymbol(card('ABC', { setSymbolPreset: 'gone/pals' }), { assigned, defaultSymbol: 'gone/zest-z', exists: existing() }), { kind: 'star' });
});

test('a card without a collector line shows no symbol', () => {
  assert.deepEqual(cardSymbol({ ...card('ABC'), footerOn: false }, { assigned: { ABC: 'zesty/wedge' } }), { kind: 'none' });
});
