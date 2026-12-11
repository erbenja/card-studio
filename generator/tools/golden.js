// Regenerate the golden baseline (test/golden): render every golden card (test/golden/cards.js) and write its layout
// facts (facts.json) and its half-size lossless WebP reference (refs/<id>.webp). The conformance suite
// (test/golden.test.js) checks every renderer against them. Run it with Card Conjurer, and only when a change to the
// layout is meant (then check the changed references by eye).
//
// Usage: node tools/golden.js [--only id,id,…] [--jobs N] [--renderer NAME]
//   --only: just these cards (the others keep their baseline); ids that are no golden card any more are dropped
import fs from 'node:fs';
import path from 'node:path';
import { openRenderer } from '../src/renderers/index.js';
import { mapLimit, defaultRenderJobs } from '../src/util/pool.js';
import { createLogger } from '../src/util/logger.js';
import { GOLDEN } from '../test/golden/cards.js';
import { renderGolden, halfSizeWebp, FACTS_FILE, REFS_DIR } from '../test/golden/golden.js';

const log = createLogger('golden', { plain: true });
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : args[i + 1]; };
const only = opt('--only', '') ? new Set(opt('--only').split(',')) : null;
const jobs = parseInt(opt('--jobs', String(defaultRenderJobs())), 10);

const unknown = only ? [...only].filter((id) => !GOLDEN.some((g) => g.id === id)) : [];
if (unknown.length) { log.error(`not a golden card: ${unknown.join(', ')}`); process.exit(1); }

const old = fs.existsSync(FACTS_FILE) ? JSON.parse(fs.readFileSync(FACTS_FILE, 'utf8')) : {};
const todo = GOLDEN.filter((g) => !only || only.has(g.id));
fs.mkdirSync(REFS_DIR, { recursive: true });
const renderer = await openRenderer({ renderer: opt('--renderer', undefined), jobs });
const facts = {}, refs = {}; // written only when every card rendered
let failed = 0;
try {
  await mapLimit(todo, renderer.jobs, async (g) => {
    try {
      const r = await renderGolden(renderer, g);
      facts[g.id] = r.facts;
      refs[g.id] = await halfSizeWebp(r.png);
      log.info(`✓ ${g.id}${JSON.stringify(old[g.id]) === JSON.stringify(r.facts) ? '' : old[g.id] ? '  (layout facts changed)' : '  (new)'}`);
    } catch (e) { failed++; log.error(`✗ ${g.id}: ${e.message}`); }
  });
} finally { await renderer.close(); }
if (failed) { log.error(`${failed} card(s) failed: the baseline is left as it was`); process.exit(1); }

// the facts of every golden card, in the set's order; cards that are no golden card any more are dropped
for (const [id, webp] of Object.entries(refs)) fs.writeFileSync(path.join(REFS_DIR, `${id}.webp`), webp);
const all = Object.fromEntries(GOLDEN.map((g) => [g.id, facts[g.id] ?? old[g.id]]).filter(([, f]) => f));
fs.writeFileSync(FACTS_FILE, JSON.stringify(all, null, 1) + '\n');
const keep = new Set(GOLDEN.map((g) => `${g.id}.webp`));
for (const f of fs.readdirSync(REFS_DIR)) if (!keep.has(f)) fs.rmSync(path.join(REFS_DIR, f));
log.info(`\n${todo.length} golden card(s) rendered with ${renderer.name}; baseline in ${path.relative(process.cwd(), path.dirname(FACTS_FILE))}`);
