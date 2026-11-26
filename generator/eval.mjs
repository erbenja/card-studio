// Compare extract.mjs results with the ground truth written by generate.mjs.
// Usage: node eval.mjs <cards.json (truth)> <results.json>
import fs from 'node:fs'; import path from 'node:path';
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
    else console.log(`✗ ${t.file} ${f}\n    want: ${JSON.stringify(t[f])}\n    got:  ${JSON.stringify(r[f])}`);
  }
}
console.log('\n' + fields.map((f) => `${f}: ${ok[f]}/${truth.length}`).join('  '));
