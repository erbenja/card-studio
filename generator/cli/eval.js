// Compare extract.js results with the ground truth written by generate.js.
// Usage: node cli/eval.js <cards.json (truth)> <results.json>
import fs from 'node:fs'; import path from 'node:path';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('eval', { plain: true });
const [truthFile, resFile] = process.argv.slice(2);
const truth = JSON.parse(fs.readFileSync(truthFile));
const res = JSON.parse(fs.readFileSync(resFile));
const norm = (s) => (s || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const fields = ['name', 'mana', 'type', 'rules', 'pt'];
const ok = Object.fromEntries(fields.map((f) => [f, 0]));
for (const t of truth) {
  const r = res.find((x) => path.basename(x.source || '') === t.file) || {};
  for (const f of fields) {
    if (norm(t[f]) === norm(r[f])) ok[f]++;
    else log.info(`✗ ${t.file} ${f}\n    want: ${JSON.stringify(t[f])}\n    got:  ${JSON.stringify(r[f])}`);
  }
}
log.info('\n' + fields.map((f) => `${f}: ${ok[f]}/${truth.length}`).join('  '));
