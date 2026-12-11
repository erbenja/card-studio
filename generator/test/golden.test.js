// The Renderer conformance suite: every card of the golden set (test/golden/cards.js), rendered through a renderer, must
// match the committed baseline: its layout facts exactly, its pixels within a tolerance (mean per-channel difference
// at half size). Runs the renderer the developer switch picks (CARD_RENDERER), or every renderer when it isn't set:
// Card Conjurer needs Google Chrome, the built-in renderer nothing. Cards of templates a renderer can't draw yet skip.
// The baseline was rendered by Card Conjurer; regenerate it with `node tools/golden.js` (only when a change to the
// layout is meant).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openRenderer, rendererName, RENDERER_NAMES } from '../src/renderers/index.js';
import { CARD_RENDERER } from '../src/config.js';
import { browserTestSkip, longTestSkip } from './studio-helper.js';
import { GOLDEN } from './golden/cards.js';
import { renderGolden, readBaseline, pixelDiff, PIXEL_TOLERANCE } from './golden/golden.js';

const baseline = readBaseline();

test('the baseline has every golden card, and only those', () => {
  assert.deepEqual(Object.keys(baseline.facts).sort(), GOLDEN.map((g) => g.id).sort());
});

for (const name of CARD_RENDERER ? [rendererName()] : RENDERER_NAMES) {
  const skip = name === 'cardconjurer' ? await browserTestSkip() : longTestSkip;
  const renderer = skip ? null : await openRenderer({ renderer: name, jobs: 4 });
  after(async () => { await renderer?.close(); });
  // start every render now: the renderer spreads them over its jobs, and each test below waits for its own
  const results = new Map(); // golden card id → its render
  for (const g of GOLDEN) {
    if (!renderer?.templates.includes(g.template)) continue;
    const r = renderGolden(renderer, g); r.catch(() => {}); results.set(g.id, r);
  }

  for (const g of GOLDEN) {
    const cant = !skip && !results.has(g.id) && `the ${name} renderer can't draw the ${g.template} template yet`;
    test(`golden card ${g.id} (${name})`, { skip: skip || cant }, async () => {
      const { facts, png } = await results.get(g.id);
      assert.deepEqual(facts, baseline.facts[g.id], `layout facts of ${g.id}`);
      const diff = await pixelDiff(png, baseline.reference(g.id));
      assert.ok(diff < PIXEL_TOLERANCE, `${g.id}: mean per-channel difference ${diff.toFixed(3)}, not under ${PIXEL_TOLERANCE}`);
    });
  }
}
