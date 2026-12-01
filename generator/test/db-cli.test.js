// The dev database tool (cli/db.js): card CRUD, raw SQL and its guards, on a scratch workspace.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../cli/db.js', import.meta.url));

test('db cli', (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'db-cli-'));
  t.after(() => fs.rmSync(ws, { recursive: true, force: true }));
  const db = (...args) => {
    const opts = args.at(-1)?.input !== undefined ? args.pop() : {};
    const r = spawnSync(process.execPath, [CLI, '--workspace', ws, ...args], { encoding: 'utf8', ...opts });
    return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
  };

  const id = db('card:new', '-', { input: '{"name":"Bolt","type":"Instant"}' }).out;
  assert.match(id, /^[a-f0-9]{16}$/);
  const set = db('card:set', id, 'footer.set=ABC', 'rulesScale=90', 'pt="1/1"');
  assert.equal(set.code, 0);
  const rec = JSON.parse(db('--json', 'card', id).out);
  assert.deepEqual([rec.card.footer.set, rec.card.rulesScale, rec.card.pt, rec.renderVersion], ['ABC', 90, '1/1', null]);
  assert.equal(JSON.parse(db('--json', 'cards', 'bolt').out).length, 1);

  const rows = JSON.parse(db('--json', 'sql', 'SELECT name FROM cards WHERE id = ?', id).out);
  assert.deepEqual(rows, [{ name: 'Bolt' }]);
  assert.match(db('sql', "UPDATE cards SET data = json_set(data, '$.name', ?) WHERE id = ?", 'Shock', id).out, /^1 row changed/);
  assert.equal(JSON.parse(db('--json', 'card', id).out).card.name, 'Shock');
  assert.equal(db('sql', 'DELETE FROM cards').code, 1);          // no WHERE: needs --yes
  assert.equal(db('card:delete', id).code, 1);                   // needs --yes
  assert.equal(db('card:delete', id, '--yes').code, 0);
  assert.equal(db('card', id).code, 1);
  assert.equal(db('card', 'nope').code, 1);
  assert.equal(db('nonsense').code, 1);
  assert.match(db('tables').out, /cards\s+0/);
});
