// Render timing: how fast a renderer starts and draws cards, through the Renderer seam. A developer tool (not part of
// npm test): run it before and after a render change, on the same machine, and put both in the PR.
//   cold start: open the renderer and get the first card, in a fresh renderer each time (median of --cold runs)
//   per card: a fixed mix of cards (a regular rare creature, a common instant, a gold mythic) rendered one at a time
//     after a warm-up; the median of each phase the renderer reports (prof) and of the wall time per card
//
// Usage: node tools/render-timing.js [--renderer NAME] [--art <image>] [--rounds 10] [--cold 3] [--json]
//   --art: the art of every card (default: the golden cards' art; use a large photo to time big art)
import os from 'node:os';
import { openRenderer } from '../src/renderers/index.js';
import { GOLDEN_ART } from '../test/golden/golden.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('render-timing', { plain: true });

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : args[i + 1]; };
const rendererName = opt('--renderer', undefined);
const artPath = opt('--art', GOLDEN_ART);
const rounds = parseInt(opt('--rounds', '10'), 10);
const coldRuns = parseInt(opt('--cold', '3'), 10);
const footer = (rarity) => ({ rarity, number: '0001', set: 'TIM', language: 'EN', artist: 'Placeholder', year: '2026' });

/** The fixed card mix. */
const MIX = [
  { name: 'Aelira, Dawn Marshal', mana: '{2}{W}{W}', type: 'Creature — Human Knight', rules: 'Vigilance\nOther creatures you control get +1/+1.{flavor}Dawn comes for all of us.', pt: '3/4', footer: footer('R') },
  { name: 'Tidal Insight', mana: '{1}{U}', type: 'Instant', rules: 'Draw two cards, then discard a card.{flavor}The tide always returns what it takes.', footer: footer('C') },
  { name: 'Kethra, Warlord of Ash', mana: '{1}{B}{R}{G}', type: 'Legendary Creature — Orc Warrior', rules: 'Menace\nAt the beginning of combat on your turn, creatures you control get +1/+0 until end of turn.', pt: '5/4', footer: footer('M') },
].map((c) => ({ ...c, artist: 'Placeholder' }));
const opts = { template: 'regular', artPath };

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const ms = (t0) => performance.now() - t0;

// cold start: open a renderer and render the first card, each time in a fresh renderer
const cold = [];
let name; // the renderer that ran, as the switch resolved it
for (let i = 0; i < coldRuns; i++) {
  const t0 = performance.now();
  const fresh = await openRenderer({ renderer: rendererName, jobs: 1 });
  const opened = ms(t0);
  await fresh.render(MIX[0], opts);
  cold.push({ open: opened, firstCard: ms(t0) });
  name = fresh.name;
  await fresh.close();
}

// per card: warm up, then render the mix `rounds` times, one card at a time
const warm = await openRenderer({ renderer: rendererName, jobs: 1 });
for (const c of MIX) await warm.render(c, opts);
const walls = [], phases = {};
for (let i = 0; i < rounds; i++) {
  for (const c of MIX) {
    const t0 = performance.now();
    const png = await warm.render(c, opts);
    walls.push(ms(t0));
    for (const [k, v] of Object.entries(png.prof || {})) (phases[k] ||= []).push(v);
  }
}
await warm.close();

const round = (x) => Math.round(x);
const result = {
  renderer: name,
  date: new Date().toISOString().slice(0, 10),
  machine: { cpu: os.cpus()[0]?.model, cores: os.cpus().length, memoryGB: Math.round(os.totalmem() / 2 ** 30), os: `${os.platform()} ${os.release()} ${os.arch()}`, node: process.version },
  art: artPath,
  coldStart: { runs: coldRuns, openMs: round(median(cold.map((c) => c.open))), firstCardMs: round(median(cold.map((c) => c.firstCard))) },
  perCard: { cards: walls.length, wallMs: round(median(walls)), phasesMs: Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, round(median(v))])) },
};
if (args.includes('--json')) log.info(JSON.stringify(result, null, 2));
else {
  const m = result.machine;
  log.info(`renderer ${result.renderer}, ${m.cpu} (${m.cores} cores, ${m.memoryGB} GB), ${m.os}, Node ${m.node}`);
  log.info(`cold start (median of ${coldRuns}): open ${result.coldStart.openMs} ms, first card ${result.coldStart.firstCardMs} ms`);
  log.info(`per card (median of ${walls.length}): ${result.perCard.wallMs} ms`);
  for (const [k, v] of Object.entries(result.perCard.phasesMs)) log.info(`  ${k.padEnd(12)} ${v} ms`);
}
