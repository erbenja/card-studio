import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SetSymbolService } from '../src/services/set-symbol-service.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'set-symbols');
const s = new SetSymbolService({ dir });

test('lists the shipped Zesty designs with their four rarity variants', () => {
  const list = s.list(), z = list.find((d) => d.id === 'zesty/zest-z');
  assert.ok(list.length >= 14);
  assert.equal(z.title, 'Zesty Z');
  assert.deepEqual(Object.keys(z.variants), ['common', 'uncommon', 'rare', 'mythic']);
  assert.equal(z.variants.rare, '/api/set-symbols/zesty/zest-z-rare.svg');
});

test('picks the variant of the card rarity, mythic for special, nothing for unknown or unsafe ids', () => {
  assert.match(s.path('zesty/zest-z', 'R'), /zest-z-rare\.svg$/);
  assert.match(s.path('zesty/zest-z', 'S'), /zest-z-mythic\.svg$/);
  assert.equal(s.path('zesty/nope', 'R'), null);
  assert.equal(s.path('../zesty/zest-z', 'R'), null);
  assert.equal(s.path('zesty/zest-z/x', 'R'), null);
});

test('serves only svg files inside a set folder', async () => {
  assert.equal((await s.file('zesty', 'zest-z-rare.svg')).type, 'image/svg+xml');
  await assert.rejects(s.file('zesty', '../../package.json'), /not found|Not found/i);
  await assert.rejects(s.file('..', 'package.json'), /not found|Not found/i);
});
