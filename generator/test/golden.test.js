// The Renderer conformance suite: every card of the golden set (test/golden/cards.js), rendered through the renderer
// the developer switch picks (CARD_RENDERER, Card Conjurer by default), must match the committed baseline: its layout
// facts exactly, its pixels within a tolerance (mean per-channel difference at half size). The baseline was rendered by
// Card Conjurer; regenerate it with `node tools/golden.js` (only when a change to the layout is meant).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openRenderer } from '../src/renderers/index.js';
import { browserTestSkip } from './studio-helper.js';
import { GOLDEN } from './golden/cards.js';
import { renderGolden, readBaseline, pixelDiff, PIXEL_TOLERANCE } from './golden/golden.js';

const skip = await browserTestSkip();
let renderer, baseline;
const results = new Map(); // golden card id → its render
before(async () => {
  if (skip) return;
  baseline = readBaseline();
  renderer = await openRenderer({ jobs: 4 });
  // start every render now: the renderer spreads them over its jobs, and each test below waits for its own
  for (const g of GOLDEN) { const r = renderGolden(renderer, g); r.catch(() => {}); results.set(g.id, r); }
});
after(async () => { await renderer?.close(); });

test('the baseline has every golden card, and only those', { skip }, () => {
  assert.deepEqual(Object.keys(baseline.facts).sort(), GOLDEN.map((g) => g.id).sort());
});

for (const g of GOLDEN) {
  test(`golden card ${g.id}`, { skip }, async () => {
    const { facts, png } = await results.get(g.id);
    assert.deepEqual(facts, baseline.facts[g.id], `layout facts of ${g.id}`);
    const diff = await pixelDiff(png, baseline.reference(g.id));
    assert.ok(diff < PIXEL_TOLERANCE, `${g.id}: mean per-channel difference ${diff.toFixed(3)}, not under ${PIXEL_TOLERANCE}`);
  });
}
