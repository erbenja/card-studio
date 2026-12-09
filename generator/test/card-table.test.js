import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCsv, parseCsv } from '../src/util/csv.js';
import { cardsToCsv, planImport } from '../src/domain/card-table.js';

test('csv round-trips quotes, separators and line breaks', () => {
  const rows = [['name', 'rules'], ['Zlatan, Fairhair', 'Flash\nWhen "it" enters; draw'], ['', ' lead space']];
  const text = toCsv(rows);
  assert.ok(text.startsWith('﻿'));
  assert.deepEqual(parseCsv(text), [rows[0], rows[1], ['', ' lead space']]);
});

test('csv reads semicolon and tab separated files and \\r\\n inside cells', () => {
  assert.deepEqual(parseCsv('name;set\r\n"A; B";X\r\n\r\nC;"line1\r\nline2"\r\n'), [['name', 'set'], ['A; B', 'X'], ['C', 'line1\nline2']]);
  assert.deepEqual(parseCsv('name\tset\nA\tB'), [['name', 'set'], ['A', 'B']]);
});

const recs = [
  { id: 'a1', card: { name: 'Bolt', mana: '{R}', oracle: 'Deal 3.', template: 'regular', footer: { set: 'OLD', rarity: '' } } },
  { id: 'b2', card: { name: 'Twin', footer: {} } },
  { id: 'b3', card: { name: 'twin ', footer: {} } },
];

test('export has a header and one row per card, frame and rarity as rendered', () => {
  const rows = parseCsv(cardsToCsv(recs));
  assert.deepEqual(rows[0].slice(0, 4), ['id', 'name', 'mana', 'type']);
  assert.equal(rows.length, 4);
  const r = Object.fromEntries(rows[0].map((h, i) => [h, rows[1][i]]));
  assert.equal(r.frame, 'regular'); assert.equal(r.rarity, 'C'); assert.equal(r.set, 'OLD'); assert.equal(r.rules, 'Deal 3.');
});

test('import pairs by name, overwrites only the columns in the file, reports the rest', () => {
  const csv = 'Name,Set,Rarity,Rules text,Extra\nbolt ,NEW,mythic,"Deal 3.\nDraw a card.",x\nTwin,S,,,\nNobody,A,,,\nBolt,Z,,,\n';
  const p = planImport(recs, csv);
  assert.deepEqual(p.columns, ['Name', 'Set', 'Rarity', 'Rules text']);
  assert.deepEqual(p.ignored, ['Extra']);
  assert.equal(p.updates.length, 1);
  const u = p.updates[0];
  assert.equal(u.id, 'a1');
  // name differs only in case/space: "bolt" is written as given; rules and footer overwritten, mana untouched
  assert.deepEqual(u.patch, { name: 'bolt', footer: { set: 'NEW', rarity: 'M' }, oracle: 'Deal 3.\nDraw a card.' });
  assert.deepEqual(p.ambiguous, [{ row: 3, name: 'Twin', count: 2 }]);
  assert.deepEqual(p.unmatched, [{ row: 4, name: 'Nobody' }]);
  assert.equal(p.errors[0].row, 5); assert.match(p.errors[0].message, /same card as line 2/);
});

test('import pairs by id first, so renamed and duplicate-named cards pair', () => {
  const p = planImport(recs, 'id,name,set\nb3,Twin Renamed,T3\nb2,Twin,\n');
  assert.deepEqual(p.updates.map((u) => [u.id, u.patch]), [['b3', { name: 'Twin Renamed', footer: { set: 'T3' } }]]);
  assert.deepEqual(p.unchanged.map((u) => u.id), ['b2']);
});

test('import rejects bad values per row and files without a name column', () => {
  const p = planImport(recs, 'name,frame\nBolt,fancy\n');
  assert.match(p.errors[0].message, /frame must be/);
  // empty frame / rarity cells keep the card's value; other empty cells empty the field
  const q = planImport([{ id: 'r', card: { name: 'R', template: 'borderless', footer: { rarity: 'M', set: 'S' } } }], 'name,frame,rarity,set\nR,,,\n');
  assert.deepEqual(q.updates[0].patch, { footer: { set: '' } });
  assert.throws(() => planImport(recs, 'set,artist\nA,B\n'), /needs a "name" column/);
  assert.throws(() => planImport(recs, ''), /empty/);
});

test('holo stamp column: exported as blank, design or none, imported (yes/no too), empty cells keep it', () => {
  const rows = parseCsv(cardsToCsv([{ id: 'h', card: { name: 'H', holoStamp: 'design', footer: { rarity: 'R' } } }, { id: 'k', card: { name: 'K', footer: {} } }, { id: 'n', card: { name: 'N', holoStamp: 'none', footer: {} } }]));
  const col = rows[0].indexOf('holo stamp');
  assert.deepEqual([rows[1][col], rows[2][col], rows[3][col]], ['design', 'blank', 'none']);
  assert.deepEqual(planImport([{ id: 'n', card: { name: 'N', footer: {} } }], 'name,holo stamp\nN,None\n').updates.map((u) => u.patch), [{ holoStamp: 'none' }]);
  const plan = planImport([{ id: 'h', card: { name: 'H', footer: {} } }, { id: 'k', card: { name: 'K', holoStamp: 'design', footer: {} } }, { id: 'e', card: { name: 'E', holoStamp: 'design', footer: {} } }],
    'name,holo stamp\nH,yes\nK,Blank\nE,\n');
  assert.deepEqual(plan.updates.map((u) => [u.name, u.patch]), [['H', { holoStamp: 'design' }], ['K', { holoStamp: 'blank' }]]);
  assert.deepEqual(plan.unchanged.map((u) => u.name), ['E']);
  assert.match(planImport([{ id: 'h', card: { name: 'H', footer: {} } }], 'name,holo\nH,shiny\n').errors[0].message, /blank.*design.*none/);
});

test('import compares Set code and Language as saves store them: trimmed, upper case', () => {
  const recs2 = [{ id: 'u', card: { name: 'Upper', footer: { set: 'ABC', language: 'EN' } } }, { id: 'l', card: { name: 'Lower', footer: { set: 'abc', language: 'en' } } }];
  const p = planImport(recs2, 'name,set,language\nUpper, abc ,en\nLower,abc,EN\n');
  assert.deepEqual(p.unchanged.map((u) => u.id), ['u']);
  assert.deepEqual(p.updates.map((u) => [u.id, u.patch]), [['l', { footer: { set: 'ABC', language: 'EN' } }]]);
});
