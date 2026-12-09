// Remembered values (GLOSSARY.md, docs/adr/0001): the rules for the Set code, Language, Artist and Copyright lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rememberCard, withUpperCaseCodes, listsFromCards, mergeLists, REMEMBERED_LIMIT } from '../src/domain/remembered-values.js';

const card = (footer) => ({ name: 'X', footerOn: true, footer });

test('a saved card puts its collector-line values at the top of each list', () => {
  const lists = rememberCard({}, card({ set: 'ABC', language: 'EN', artist: 'John Avon', copyright: '© Me', rarity: 'R' }));
  assert.deepEqual(lists, { set: ['ABC'], language: ['EN'], artist: ['John Avon'], copyright: ['© Me'] });
  const next = rememberCard(lists, card({ set: 'XYZ', artist: 'Rebecca Guay' }));
  assert.deepEqual(next, { set: ['XYZ', 'ABC'], language: ['EN'], artist: ['Rebecca Guay', 'John Avon'], copyright: ['© Me'] });
});

test('a value used again moves to the top; each list keeps the 50 most recent', () => {
  assert.equal(REMEMBERED_LIMIT, 50);
  const artists = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => `Artist ${from - i}`); // newest first
  let lists = {};
  for (let i = 1; i <= 50; i++) lists = rememberCard(lists, card({ artist: `Artist ${i}` }));
  lists = rememberCard(lists, card({ artist: 'Artist 1' }));
  assert.deepEqual(lists.artist, ['Artist 1', ...artists(50, 2)]);
  lists = rememberCard(lists, card({ artist: 'Artist 51' }));
  assert.deepEqual(lists.artist, ['Artist 51', 'Artist 1', ...artists(50, 3)]);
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
    ...Array.from({ length: 52 }, (_, i) => ({ card: card({ language: `L${i}` }), updated: new Date(Date.UTC(2025, 0, 1, 0, i)).toISOString() })),
  ];
  const lists = listsFromCards(records);
  assert.deepEqual(lists.set, ['NEW', 'OLD']);
  assert.deepEqual(lists.artist, ['B', 'C', 'A']);
  assert.deepEqual(lists.language, Array.from({ length: 50 }, (_, i) => `L${51 - i}`)); // the 50 newest: L51…L2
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

test('a merged list keeps at most 50 values: the current ones first', () => {
  const current = { artist: Array.from({ length: 48 }, (_, i) => `Mine ${i + 1}`) };
  const file = { artist: ['Mine 2', 'File 1', 'File 2', 'File 3', 'File 4'] };
  assert.deepEqual(mergeLists(current, file).artist, [...current.artist, 'File 1', 'File 2']);
  assert.equal(mergeLists({ set: Array.from({ length: 50 }, (_, i) => `S${i}`) }, { set: ['NEW'] }).set.length, 50);
});

test('a file without lists, or with a field missing or not a list, leaves those lists unchanged', () => {
  const current = { set: ['ABC'], language: ['EN'], artist: ['John Avon'], copyright: ['© Me'] };
  assert.deepEqual(mergeLists(current, undefined), current);
  assert.deepEqual(mergeLists(current, { set: 'QQQ', artist: null }), current);
});
