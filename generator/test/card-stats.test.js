import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardStats, shownSetSymbol } from '../ui/card-stats.js';

const card = (mana, type = 'Creature — Bear', { template = 'regular', rarity = '', set = '' } = {}) =>
  ({ name: 'x', mana, type, template, footer: { rarity, set } });

test('mono and multicolor costs: Card color, Pip count, Mana value', () => {
  const s = cardStats([card('{1}{W}'), card('{2}{U}{U}'), card('{B}{R}')]);
  assert.equal(s.count, 3);
  assert.deepEqual(s.colors, { W: 1, U: 1, B: 0, R: 0, G: 0, Multicolor: 1, Colorless: 0 });
  assert.deepEqual(s.pips, { W: 1, U: 2, B: 1, R: 1, G: 0 });
  assert.deepEqual(s.curve, { 0: 0, 1: 0, 2: 2, 3: 0, 4: 1, 5: 0, 6: 0, '7+': 0 });
});

test('hybrid counts for both colors, {2/W} is 2 and white, Phyrexian is its color, X is 0, C and S are colorless', () => {
  const s = cardStats([card('{W/U}'), card('{2/W}{2/W}'), card('{1}{G/P}'), card('{X}{R}'), card('{C}{S}{2}')]);
  assert.deepEqual(s.colors, { W: 1, U: 0, B: 0, R: 1, G: 1, Multicolor: 1, Colorless: 1 });
  assert.deepEqual(s.pips, { W: 3, U: 1, B: 0, R: 1, G: 1 });
  assert.deepEqual(s.curve, { 0: 0, 1: 2, 2: 1, 3: 0, 4: 2, 5: 0, 6: 0, '7+': 0 });
});

test('lands with no cost are off the Mana curve and Colorless; a non-land with an empty cost sits at 0', () => {
  const s = cardStats([card('', 'Basic Land — Forest'), card('', 'Land'), card('', 'Artifact'), card('{0}', 'Artifact Creature — Golem')]);
  assert.equal(s.count, 4);
  assert.equal(s.colors.Colorless, 4);
  assert.deepEqual(s.curve, { 0: 2, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, '7+': 0 });
});

test('card types: a multi-type line counts under each type, supertypes and subtypes are ignored, empty is No type', () => {
  const s = cardStats([card('{2}', 'Artifact Creature — Golem'), card('{R}', 'Instant'), card('', 'Legendary Snow Land - Forest Artifact'),
    card('{1}', ''), card('{1}', 'Kindred sorcery — Elf'), card('{3}', 'Legendary Planeswalker — Jace')]);
  assert.deepEqual(s.types, { Creature: 1, Instant: 1, Sorcery: 1, Artifact: 1, Enchantment: 0, Land: 1, Planeswalker: 1, Battle: 0, 'No type': 1 });
});

test('rarity: an empty rarity counts as Common', () => {
  const s = cardStats([card('{1}', 'Instant', { rarity: '' }), card('{1}', 'Instant', { rarity: 'C' }), card('{1}', 'Instant', { rarity: 'M' }), card('{1}', 'Instant', { rarity: 'S' })]);
  assert.deepEqual(s.rarities, { C: 2, U: 0, R: 0, M: 1, S: 1 });
});

test('tokens are left out of every statistic and counted on their own', () => {
  const s = cardStats([card('{G}'), card('', 'Token Creature — Saproling', { template: 'token' }), card('', 'Token Artifact — Treasure', { template: 'token-full', rarity: 'R' }), card('', 'Token Creature — Elf', { template: 'token-borderless' })]);
  assert.equal(s.count, 1);
  assert.equal(s.tokens, 3);
  assert.deepEqual(s.colors, { W: 0, U: 0, B: 0, R: 0, G: 1, Multicolor: 0, Colorless: 0 });
  assert.deepEqual(s.types, { Creature: 1, Instant: 0, Sorcery: 0, Artifact: 0, Enchantment: 0, Land: 0, Planeswalker: 0, Battle: 0, 'No type': 0 });
  assert.deepEqual(s.rarities, { C: 1, U: 0, R: 0, M: 0, S: 0 });
  assert.equal(s.curve[0], 0);
});

test('per-set rows: card count and rarity split per Set code (trimmed), cards without one in their own group, tokens left out', () => {
  const s = cardStats([card('{1}', 'Instant', { set: 'ABC', rarity: 'R' }), card('{1}', 'Instant', { set: ' ABC ' }), card('{1}', 'Instant', { set: 'XYZ', rarity: 'M' }),
    card('{1}', 'Instant'), card('', 'Token Creature — Elf', { template: 'token', set: 'XYZ' })]);
  assert.deepEqual(s.sets, [
    { set: 'ABC', count: 2, rarities: { C: 1, U: 0, R: 1, M: 0, S: 0 } },
    { set: 'XYZ', count: 1, rarities: { C: 0, U: 0, R: 0, M: 1, S: 0 } },
    { set: '', count: 1, rarities: { C: 1, U: 0, R: 0, M: 0, S: 0 } },
  ]);
});

// A Set's shown symbol: its Set default symbol, else the Symbol design most of its cards chose, else none (the Default symbol)
const sym = (set, preset = null, template = 'regular') => ({ ...card('{1}', 'Instant', { set, template }), setSymbolPreset: preset });
const designs = (...ids) => ({ exists: (id) => ids.includes(id) });

test("Set's shown symbol: the Set default symbol wins over the cards' designs", () => {
  const cards = [sym('ABC', 'a/one'), sym('ABC', 'a/one'), sym('ABC')];
  assert.equal(shownSetSymbol(cards, 'ABC', { setDefaults: { ABC: 'b/two' }, ...designs('a/one', 'b/two') }), 'b/two');
});

test("Set's shown symbol: without a Set default, the design most of the Set's cards chose", () => {
  const cards = [sym('ABC', 'a/one'), sym('ABC', 'b/two'), sym('ABC', 'b/two'), sym('ABC'), sym('XYZ', 'a/one'), sym('XYZ', 'a/one')];
  assert.equal(shownSetSymbol(cards, 'ABC', designs('a/one', 'b/two')), 'b/two');
});

test("Set's shown symbol: a tie for most-used, or cards that all follow Use default (or have an uploaded image), give none", () => {
  const ids = designs('a/one', 'b/two');
  assert.equal(shownSetSymbol([sym('ABC', 'a/one'), sym('ABC', 'b/two'), sym('ABC')], 'ABC', ids), null);
  assert.equal(shownSetSymbol([sym('ABC'), sym('ABC')], 'ABC', ids), null); // uploaded images reach the summary as null too
});

test("Set's shown symbol: Tokens don't decide it", () => {
  const cards = [sym('ABC', 'a/one'), sym('ABC', 'b/two', 'token'), sym('ABC', 'b/two', 'token-full')];
  assert.equal(shownSetSymbol(cards, 'ABC', designs('a/one', 'b/two')), 'a/one');
});

test("Set's shown symbol: a deleted design is skipped, as the Set default and as the most-used", () => {
  const cards = [sym('ABC', 'gone/one'), sym('ABC', 'gone/one'), sym('ABC', 'a/one')];
  assert.equal(shownSetSymbol(cards, 'ABC', { setDefaults: { ABC: 'gone/two' }, ...designs('a/one') }), 'a/one');
});

test("Set's shown symbol: Set codes compared as the library groups them (trimmed, upper case)", () => {
  const cards = [sym(' abc ', 'a/one'), sym('Abc', 'a/one'), sym('ABC', 'b/two')];
  assert.equal(shownSetSymbol(cards, 'ABC', designs('a/one', 'b/two')), 'a/one');
  assert.equal(shownSetSymbol([sym('ABC')], 'ABC', { setDefaults: { ABC: 'b/two' }, ...designs('b/two') }), 'b/two');
});
