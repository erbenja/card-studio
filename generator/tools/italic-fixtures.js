// Render italic/flavor edge-case cards with known expected extraction, for regression testing.
// Usage: node tools/italic-fixtures.js [outDir=testdata-italic]
//        node cli/extract.js testdata-italic --out testdata-italic/results.json
//        node cli/eval.js testdata-italic/cards.json testdata-italic/results.json
// cards.json holds the expected *extracted* fields (rules = oracle + {flavor} + flavor), like generate.js.
import fs from 'node:fs';
import path from 'node:path';
import { openCardConjurer } from '../src/engines/cardconjurer.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('fixtures', { plain: true });

const out = path.resolve(process.argv[2] || 'testdata-italic');
const CASES = [
  { file: 'a-ability-word.png', name: 'Tidal Scout', mana: '{1}{U}', type: 'Creature — Merfolk Scout', pt: '1/2',
    render: '{i}Landfall{/i} — Whenever a land you control enters, scry 1.\n\n{i}The tide reveals what the sand forgets.{/i}',
    rules: 'Landfall — Whenever a land you control enters, scry 1.{flavor}The tide reveals what the sand forgets.' },
  { file: 'b-reminder-and-attribution.png', name: 'Vault Breaker', mana: '{2}{R}', type: 'Creature — Goblin Rogue', pt: '3/1',
    render: 'Menace {i}(This creature can\'t be blocked except by two or more creatures.){/i}\n\n{i}"Locks are just suggestions."{/i}\n— Grizzle, master thief',
    rules: 'Menace (This creature can\'t be blocked except by two or more creatures.){flavor}"Locks are just suggestions."\n— Grizzle, master thief' },
  { file: 'c-italic-no-divider.png', name: 'Quiet Study', mana: '{U}', type: 'Instant', pt: '',
    render: 'Draw a card.\n{i}Knowledge is a lantern in a dark library.{/i}',
    rules: 'Draw a card.{flavor}Knowledge is a lantern in a dark library.' },
  { file: 'd-reminder-only.png', name: 'Stone Wall', mana: '{1}{W}', type: 'Creature — Wall', pt: '0/5',
    render: 'Defender\n{i}(This creature can\'t attack.){/i}',
    rules: 'Defender\n(This creature can\'t attack.)' },
];
fs.mkdirSync(out, { recursive: true });
const cc = await openCardConjurer();
for (const c of CASES) fs.writeFileSync(path.join(out, c.file), await cc.render({ ...c, rules: c.render }));
await cc.close();
fs.writeFileSync(path.join(out, 'cards.json'), JSON.stringify(CASES.map(({ render, ...c }) => c), null, 2));
log.info(`Wrote ${CASES.length} fixtures to ${out}`);
