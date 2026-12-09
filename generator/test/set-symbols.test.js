import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SetSymbolService } from '../src/services/set-symbol-service.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'set-symbols');
const s = new SetSymbolService({ dir });

test('lists the shipped Zesty designs with their five rarity variants', () => {
  const list = s.list(), z = list.find((d) => d.id === 'zesty/zest-z');
  assert.ok(list.length >= 14);
  assert.equal(z.title, 'Zesty Z');
  assert.deepEqual(Object.keys(z.variants), ['common', 'uncommon', 'rare', 'mythic', 'special']);
  assert.equal(z.variants.rare, '/api/set-symbols/zesty/zest-z-rare.svg');
});

test('picks the variant of the card rarity, nothing for unknown or unsafe ids', () => {
  assert.match(s.path('zesty/zest-z', 'R'), /zest-z-rare\.svg$/);
  assert.match(s.path('zesty/zest-z', 'S'), /zest-z-special\.svg$/);
  assert.equal(s.path('zesty/nope', 'R'), null);
  assert.equal(s.path('../zesty/zest-z', 'R'), null);
  assert.equal(s.path('zesty/zest-z/x', 'R'), null);
});

test('serves only symbol files inside a set folder', async () => {
  assert.equal((await s.file('zesty', 'zest-z-rare.svg')).type, 'image/svg+xml');
  await assert.rejects(s.file('zesty', '../../package.json'), /not found|Not found/i);
  await assert.rejects(s.file('..', 'package.json'), /not found|Not found/i);
});

// ---------- uploaded sets ----------
import fs from 'node:fs';
import os from 'node:os';
import sharp from 'sharp';
import { parseSymbolFile } from '../src/services/set-symbol-service.js';
import zlib from 'node:zlib';
import { zip, unzip } from '../src/util/zip.js';
import { RenderService } from '../src/services/render-service.js';

const SVG = (fill) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="${fill}"/></svg>`);
const userSet = () => { const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'symsets-')); return { userDir, s: new SetSymbolService({ dir, userDir }) }; };

test('reads design and rarity from uploaded file names', () => {
  assert.deepEqual(parseSymbolFile('Crown_Rare.svg'), { design: 'crown', variant: 'rare' });
  assert.deepEqual(parseSymbolFile('big crown-m.PNG'), { design: 'big-crown', variant: 'mythic' });
  assert.deepEqual(parseSymbolFile('crown-uncommon.webp'), { design: 'crown', variant: 'uncommon' });
  assert.deepEqual(parseSymbolFile('Crown-Special.svg'), { design: 'crown', variant: 'special' });
  assert.deepEqual(parseSymbolFile('crown-s.png'), { design: 'crown', variant: 'special' });
  assert.deepEqual(parseSymbolFile('logo.svg'), { design: 'logo', variant: 'common' }); // one design for every rarity
});

test('unzip reads what zip writes, and deflated entries', () => {
  const files = [{ name: 'a/crown-r.svg', data: SVG('red') }, { name: 'b.txt', data: Buffer.from('hi') }];
  assert.deepEqual(unzip(zip(files)).map((f) => [f.name, f.data.toString()]), files.map((f) => [f.name, f.data.toString()]));
  assert.throws(() => unzip(Buffer.from('nope')), /not a ZIP/);
  // a deflated entry (what most ZIP tools write): rebuild zip()'s single stored entry with compressed data
  const data = SVG('green'), name = Buffer.from('crown-m.svg'), raw = zlib.deflateRawSync(data), stored = zip([{ name: 'crown-m.svg', data }]);
  const local = Buffer.from(stored.subarray(0, 30)), cen = Buffer.from(stored.subarray(30 + name.length + data.length, 30 + name.length + data.length + 46));
  local.writeUInt16LE(8, 8); local.writeUInt32LE(raw.length, 18);
  cen.writeUInt16LE(8, 10); cen.writeUInt32LE(raw.length, 20);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + raw.length, 16);
  const [entry] = unzip(Buffer.concat([local, name, raw, cen, name, end]));
  assert.ok(entry.data.equals(data));
});

test('an uploaded set: images and a ZIP become designs with rarity variants, listed after the built-in sets', async (t) => {
  const { userDir, s } = userSet();
  t.after(() => fs.rmSync(userDir, { recursive: true, force: true }));
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#0f0' } }).png().toBuffer();
  await s.addFile('My Set', 'crown-common.svg', SVG('black'));
  await s.addFile('My Set', 'crown-r.png', png);
  const z = await s.addFile('My Set', 'more.zip', zip([{ name: 'set/logo.svg', data: SVG('blue') }, { name: '__MACOSX/._logo.svg', data: Buffer.from('x') }, { name: 'readme.txt', data: Buffer.from('x') }]));
  assert.deepEqual(z, { set: 'my-set', setTitle: 'My Set', designs: ['logo'], skipped: ['readme.txt'] });
  const mine = s.list().filter((d) => d.set === 'my-set');
  assert.deepEqual(mine.map((d) => [d.id, d.title, d.setTitle, d.custom, Object.keys(d.variants)]),
    [['my-set/crown', 'Crown', 'My Set', true, ['common', 'rare']], ['my-set/logo', 'Logo', 'My Set', true, ['common']]]);
  assert.ok(s.list().findIndex((d) => d.set === 'zesty') < s.list().findIndex((d) => d.set === 'my-set'));
  assert.match(s.path('my-set/crown', 'R'), /crown-rare\.png$/);
  assert.match(s.path('my-set/crown', 'M'), /crown-common\.svg$/); // no mythic: falls back to another variant
  await s.addFile('My Set', 'crown-mythic.svg', SVG('red'));
  assert.match(s.path('my-set/crown', 'S'), /crown-mythic\.svg$/); // no special: its mythic variant
  assert.equal((await s.file('my-set', 'crown-rare.png')).type, 'image/png');
  // re-uploading the same design and rarity in another format replaces it
  await s.addFile('My Set', 'crown-rare.svg', SVG('gold'));
  assert.match(s.path('my-set/crown', 'R'), /crown-rare\.svg$/);
  assert.ok(!fs.existsSync(path.join(userDir, 'my-set', 'crown-rare.png')));
});

test('uploads are refused for built-in set names, empty names and files that are not images; built-in sets cannot be deleted', async (t) => {
  const { userDir, s } = userSet();
  t.after(() => fs.rmSync(userDir, { recursive: true, force: true }));
  await assert.rejects(s.addFile('Zesty', 'a-r.svg', SVG('red')), /built-in set/);
  await assert.rejects(s.addFile('  ', 'a-r.svg', SVG('red')), /name/);
  await assert.rejects(s.addFile('X', 'a-r.png', Buffer.from('not a png')), /no symbol images/);
  assert.throws(() => s.deleteSet('zesty'), /can't be deleted/);
  await s.addFile('X', 'a-r.svg', SVG('red'));
  s.deleteSet('x');
  assert.equal(s.list().some((d) => d.set === 'x'), false);
  assert.equal(s.path('x/a', 'R'), null);
});

test('rendering: the card symbol, else the default symbol from the settings, else the star', async () => {
  let got;
  const engine = { render: async (c, o) => { got = o.setSymbolPath; return Object.assign(Buffer.alloc(0), { nameFit: 1 }); } };
  let settings = {};
  const r = new RenderService({ engine, placement: {}, uploads: { path: (id) => `/uploads/${id}` }, symbols: s, settings: { get: () => settings } });
  const card = (extra) => ({ name: 'X', footerOn: true, footer: { rarity: 'R' }, ...extra });
  await r.render(card({})); assert.equal(got, null); // the star
  settings = { defaultSetSymbol: 'zesty/zest-z' };
  await r.render(card({})); assert.match(got, /zest-z-rare\.svg$/);
  await r.render(card({ setSymbolPreset: 'zesty/wedge' })); assert.match(got, /wedge-rare\.svg$/);
  await r.render(card({ setSymbolId: 'abc.png' })); assert.equal(got, '/uploads/abc.png');
  await r.render(card({ setSymbolPreset: 'gone/design' })); assert.match(got, /zest-z-rare\.svg$/); // deleted set → default
});

test('rendering: a Set\'s Assigned symbol overrides every card\'s own choice; a deleted one does not count', async () => {
  let got;
  const engine = { render: async (c, o) => { got = o.setSymbolPath; return Object.assign(Buffer.alloc(0), { nameFit: 1 }); } };
  const settings = { defaultSetSymbol: 'zesty/zest-z', assignedSymbols: { ABC: 'zesty/wedge', OLD: 'gone/design' } };
  const r = new RenderService({ engine, placement: {}, uploads: { path: (id) => `/uploads/${id}` }, symbols: s, settings: { get: () => settings } });
  const card = (set, extra) => ({ name: 'X', footerOn: true, footer: { rarity: 'R', set }, ...extra });
  let out = await r.render(card('ABC')); assert.match(got, /wedge-rare\.svg$/);
  assert.equal(out.symbol, 'setSymbol:zesty/wedge'); // what the image shows, kept with the saved image
  await r.render(card(' abc ')); assert.match(got, /wedge-rare\.svg$/);
  await r.render(card('ABC', { setSymbolPreset: 'zesty/zest-z' })); assert.match(got, /wedge-rare\.svg$/);
  await r.render(card('ABC', { setSymbolId: 'abc.png' })); assert.match(got, /wedge-rare\.svg$/);
  await r.render(card('XYZ', { setSymbolId: 'abc.png' })); assert.equal(got, '/uploads/abc.png');
  await r.render(card('OLD')); assert.match(got, /zest-z-rare\.svg$/); // its symbol was deleted: the Default symbol
  out = await r.render({ ...card('ABC'), footerOn: false }); assert.equal(got, null);
  assert.equal(out.symbol, 'none');
});

test('downloads a set or one design as a ZIP of re-uploadable files', async () => {
  const one = await s.zipSet('zesty', 'zest-z');
  assert.equal(one.name, 'zesty-zest-z-set-symbols.zip');
  assert.deepEqual(unzip(one.data).map((e) => e.name), ['zest-z-common.svg', 'zest-z-mythic.svg', 'zest-z-rare.svg', 'zest-z-special.svg', 'zest-z-uncommon.svg']);
  const all = unzip((await s.zipSet('zesty')).data);
  assert.equal(all.length, s.list().filter((d) => d.set === 'zesty').length * 5);
  assert.ok(all.every((e) => parseSymbolFile(e.name).design && e.name.endsWith('.svg')));
  await assert.rejects(s.zipSet('zesty', 'no-such-design'), /not found/i);
  await assert.rejects(s.zipSet('../etc'), /not found/i);
});
