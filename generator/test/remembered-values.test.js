// Remembered values (GLOSSARY.md, docs/adr/0001): the rules for the Set code, Language, Artist and Copyright lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rememberCard, withUpperCaseCodes, listsFromCards, mergeLists } from '../src/domain/remembered-values.js';

const card = (footer) => ({ name: 'X', footerOn: true, footer });

test('a saved card puts its collector-line values at the top of each list', () => {
  const lists = rememberCard({}, card({ set: 'ABC', language: 'EN', artist: 'John Avon', copyright: '© Me', rarity: 'R' }));
  assert.deepEqual(lists, { set: ['ABC'], language: ['EN'], artist: ['John Avon'], copyright: ['© Me'] });
  const next = rememberCard(lists, card({ set: 'XYZ', artist: 'Rebecca Guay' }));
  assert.deepEqual(next, { set: ['XYZ', 'ABC'], language: ['EN'], artist: ['Rebecca Guay', 'John Avon'], copyright: ['© Me'] });
});

test('a value used again moves to the top; each list keeps the 10 most recent', () => {
  let lists = {};
  for (let i = 1; i <= 10; i++) lists = rememberCard(lists, card({ artist: `Artist ${i}` }));
  lists = rememberCard(lists, card({ artist: 'Artist 1' }));
  assert.deepEqual(lists.artist, ['Artist 1', 'Artist 10', 'Artist 9', 'Artist 8', 'Artist 7', 'Artist 6', 'Artist 5', 'Artist 4', 'Artist 3', 'Artist 2']);
  lists = rememberCard(lists, card({ artist: 'Artist 11' }));
  assert.deepEqual(lists.artist, ['Artist 11', 'Artist 1', 'Artist 10', 'Artist 9', 'Artist 8', 'Artist 7', 'Artist 6', 'Artist 5', 'Artist 4', 'Artist 3']);
});

test('values are trimmed; Set code and Language are upper case and compared ignoring case, Artist and Copyright with case', () => {
  let lists = rememberCard({}, card({ set: ' abc ', language: 'en', artist: ' John Avon ', copyright: '  ' }));
  lists = rememberCard(lists, card({ set: 'XYZ', language: 'de' }));
  lists = rememberCard(lists, card({ set: 'Abc', language: 'EN', artist: 'john avon' }));
  assert.deepEqual(lists, { set: ['ABC', 'XYZ'], language: ['EN', 'DE'], artist: ['john avon', 'John Avon'], copyright: [] });
});

test('a saved card keeps its Set code and Language trimmed and in upper case; other fields and the card passed in are unchanged', () => {
  const c = card({ set: ' abc ', language: 'en', artist: ' john avon ', rarity: 'R' });
  assert.deepEqual(withUpperCaseCodes(c), card({ set: 'ABC', language: 'EN', artist: ' john avon ', rarity: 'R' }));
  assert.equal(c.footer.set, ' abc ');
  assert.deepEqual(withUpperCaseCodes({ name: 'No footer' }), { name: 'No footer' });
});

test('the one-time fill takes the saved cards most recently updated first, with the same rules and limit', () => {
  const records = [
    { card: card({ set: 'old', artist: 'A' }), updated: '2026-01-01T00:00:00.000Z' },
    { card: card({ set: 'NEW', artist: 'B' }), updated: '2026-03-01T00:00:00.000Z' },
    { card: card({ set: 'Old', artist: 'C' }), updated: '2026-02-01T00:00:00.000Z' },
    ...Array.from({ length: 12 }, (_, i) => ({ card: card({ language: `L${i}` }), updated: `2025-01-${String(i + 1).padStart(2, '0')}T00:00:00.000Z` })),
  ];
  const lists = listsFromCards(records);
  assert.deepEqual(lists.set, ['NEW', 'OLD']);
  assert.deepEqual(lists.artist, ['B', 'C', 'A']);
  assert.deepEqual(lists.language, ['L11', 'L10', 'L9', 'L8', 'L7', 'L6', 'L5', 'L4', 'L3', 'L2']);
  assert.deepEqual(lists.copyright, []);
});

test('a settings file\'s lists are merged: the current values keep their place first, then the file\'s new ones in its order', () => {
  const current = { set: ['ABC', 'XYZ'], language: ['EN'], artist: ['John Avon'], copyright: [] };
  const file = { set: ['QQQ', 'ABC', 'RRR'], language: ['DE'], artist: ['Rebecca Guay', 'John Avon'], copyright: ['© Me'] };
  assert.deepEqual(mergeLists(current, file), { set: ['ABC', 'XYZ', 'QQQ', 'RRR'], language: ['EN', 'DE'], artist: ['John Avon', 'Rebecca Guay'], copyright: ['© Me'] });
});

test('merged values follow the recording rules: trimmed, Set code and Language upper case and compared ignoring case, Artist and Copyright with case', () => {
  const current = { set: ['ABC'], language: ['EN'], artist: ['John Avon'], copyright: [] };
  const file = { set: [' abc ', 'xyz', 'XYZ'], language: ['en', ' de'], artist: ['john avon', ' John Avon ', ''], copyright: ['  ', 42, null] };
  assert.deepEqual(mergeLists(current, file), { set: ['ABC', 'XYZ'], language: ['EN', 'DE'], artist: ['John Avon', 'john avon'], copyright: [] });
});

test('a merged list keeps at most 10 values: the current ones first', () => {
  const current = { artist: Array.from({ length: 8 }, (_, i) => `Mine ${i + 1}`) };
  const file = { artist: ['Mine 2', 'File 1', 'File 2', 'File 3', 'File 4'] };
  assert.deepEqual(mergeLists(current, file).artist, [...current.artist, 'File 1', 'File 2']);
  assert.deepEqual(mergeLists({ set: Array.from({ length: 10 }, (_, i) => `S${i}`) }, { set: ['NEW'] }).set.length, 10);
});

test('a file without lists, or with a field missing or not a list, leaves those lists unchanged', () => {
  const current = { set: ['ABC'], language: ['EN'], artist: ['John Avon'], copyright: ['© Me'] };
  assert.deepEqual(mergeLists(current, undefined), current);
  assert.deepEqual(mergeLists(current, { set: 'QQQ', artist: null }), current);
});
