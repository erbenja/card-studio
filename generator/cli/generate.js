// Generate MTG-style cards with the card renderer.
// Usage: node cli/generate.js [count=6] [outDir=./output] [seed] [--template regular|borderless] [--jobs N] [--renderer NAME]
import { openRenderer } from '../src/renderers/index.js';
import { TEMPLATES } from '../src/domain/templates.js';
import { mapLimit, defaultRenderJobs } from '../src/util/pool.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('generate', { plain: true });

const here = path.dirname(fileURLToPath(import.meta.url));
const ti = process.argv.indexOf('--template');
const TEMPLATE = ti > 0 ? process.argv.splice(ti, 2)[1] : 'regular';
if (!TEMPLATES[TEMPLATE]) { log.error(`Unknown template "${TEMPLATE}" (available: ${Object.keys(TEMPLATES).join(', ')})`); process.exit(1); }
const ji = process.argv.indexOf('--jobs');
const JOBS = ji > 0 ? parseInt(process.argv.splice(ji, 2)[1], 10) : defaultRenderJobs();
const ri = process.argv.indexOf('--renderer');
const RENDERER = ri > 0 ? process.argv.splice(ri, 2)[1] : undefined;
const COUNT = parseInt(process.argv[2] || '6', 10);
const OUT = path.resolve(process.argv[3] || path.join(here, '..', 'output'));
let seed = parseInt(process.argv[4] || String(Date.now() % 1e9), 10);

// ---------- tiny seeded RNG + random card text ----------
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rand() * a.length)];
const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

const ADJ = ['Ancient', 'Gilded', 'Feral', 'Hollow', 'Radiant', 'Shrouded', 'Ember', 'Verdant', 'Frostbound', 'Restless', 'Sunken', 'Thorned', 'Vengeful', 'Whispering', 'Iron', 'Ashen'];
const NOUN = ['Sentinel', 'Wanderer', 'Oracle', 'Behemoth', 'Herald', 'Revenant', 'Drake', 'Alchemist', 'Colossus', 'Stalker', 'Warden', 'Tyrant', 'Seer', 'Marauder'];
const PLACE = ['the Spire', 'Duskmoor', 'the Shattered Vale', 'Kel-Varra', 'the Deep Roots', 'Ironhold', 'the Ember Coast'];
const SPELL = ['Surge', 'Rebuke', 'Cataclysm', 'Bloom', 'Requiem', 'Insight', 'Ward', 'Torrent', 'Pact', 'Reckoning'];
const SUBTYPES = ['Human Wizard', 'Elf Druid', 'Dragon', 'Zombie Knight', 'Spirit', 'Goblin Warrior', 'Merfolk Rogue', 'Golem', 'Vampire Noble', 'Beast', 'Angel', 'Elemental'];
const KEYWORDS = ['Flying', 'Trample', 'Haste', 'Vigilance', 'Deathtouch', 'Lifelink', 'Reach', 'First strike', 'Menace', 'Hexproof', 'Ward {2}'];
const FLAVOR = ['"The old roads remember every footstep."', 'No map shows where it sleeps.', '"Power is a debt. Someone always pays."', 'It hungers not for flesh, but for silence.', '"We built the walls. The forest was patient."'];
const COLORS = ['W', 'U', 'B', 'R', 'G'];

const ABILITIES = [
  () => `When ~ enters, draw a card.`,
  () => `When ~ enters, target creature an opponent controls gets -${int(1, 3)}/-${int(1, 3)} until end of turn.`,
  () => `{T}: Add {${pick(CARD_COLORS)}}.`,
  () => `{${int(1, 3)}}{${pick(CARD_COLORS)}}: ~ gets +${int(1, 2)}/+0 until end of turn.`,
  () => `Whenever ~ attacks, you gain ${int(1, 3)} life.`,
  () => `At the beginning of your upkeep, scry ${int(1, 2)}.`,
  () => `Whenever another creature you control dies, put a +1/+1 counter on ~.`,
  () => `{${int(2, 4)}}, {T}, Sacrifice ~: Destroy target artifact or enchantment.`,
  () => `Creatures you control get +1/+0.`,
];
const SPELL_EFFECTS = [
  () => `~ deals ${int(2, 5)} damage to any target.`,
  () => `Draw ${int(2, 3)} cards, then discard a card.`,
  () => `Destroy target creature with mana value ${int(2, 4)} or less.`,
  () => `Counter target spell unless its controller pays {${int(2, 3)}}.`,
  () => `Create ${int(1, 3)} 1/1 green Saproling creature tokens.`,
  () => `Return target creature card from your graveyard to your hand.`,
  () => `Target creature gets +${int(2, 4)}/+${int(2, 4)} and gains trample until end of turn.`,
  () => `Exile target nonland permanent. Its controller creates a Treasure token.`,
];

function manaCost(colors, cmc) {
  const pips = colors.flatMap((c) => Array(int(1, 2)).fill(c));
  const generic = Math.max(0, cmc - pips.length);
  return (generic ? `{${generic}}` : '') + pips.map((c) => `{${c}}`).join('');
}

let CARD_COLORS = COLORS;
function randomCard() {
  const kind = pick(['creature', 'creature', 'creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'legend']);
  const colors = [...new Set([pick(COLORS), ...(rand() < 0.2 ? [pick(COLORS)] : [])])];
  const cmc = int(1, 6);
  CARD_COLORS = colors;
  let name, type, rules, pt = '', mana = manaCost(colors, cmc);
  if (kind === 'creature' || kind === 'legend') {
    name = kind === 'legend' ? `${pick(['Varek', 'Ilsa', 'Tormund', 'Seraphine', 'Kaelo', 'Mirri', 'Odric'])}, the ${pick(ADJ)}` : `${pick(ADJ)} ${pick(NOUN)}`;
    type = `${kind === 'legend' ? 'Legendary ' : ''}Creature — ${pick(SUBTYPES)}`;
    const kws = [...new Set([pick(KEYWORDS), ...(rand() < 0.4 ? [pick(KEYWORDS)] : [])])];
    rules = [kws.join(', '), pick(ABILITIES)()].join('\n');
    pt = `${int(1, cmc + 1)}/${int(1, cmc + 1)}`;
  } else if (kind === 'instant' || kind === 'sorcery') {
    name = `${pick(ADJ)} ${pick(SPELL)}`;
    type = kind === 'instant' ? 'Instant' : 'Sorcery';
    rules = pick(SPELL_EFFECTS)();
  } else if (kind === 'artifact') {
    name = `${pick(ADJ)} ${pick(['Relic', 'Engine', 'Idol', 'Lantern', 'Compass'])}`;
    type = 'Artifact';
    mana = `{${cmc}}`;
    rules = [pick(ABILITIES)(), pick(ABILITIES)()].join('\n');
  } else {
    name = `${pick(['Oath', 'Curse', 'Dawn', 'Echo'])} of ${pick(PLACE)}`;
    type = 'Enchantment';
    rules = pick(ABILITIES)();
  }
  if (rand() < 0.5) rules += `{flavor}${pick(FLAVOR)}`;
  rules = rules.replace(/~/g, name.split(',')[0]);
  return { name, mana, type, rules, pt, artist: 'Placeholder' };
}

// ---------- render ----------
fs.mkdirSync(OUT, { recursive: true });
const cards = Array.from({ length: COUNT }, randomCard); // drawn up front so the seed fully determines the set
const t0 = performance.now();
const cc = await openRenderer({ renderer: RENDERER, jobs: Math.min(JOBS, COUNT) });
const manifest = await mapLimit(cards, cc.jobs, async (c, i) => {
  const t1 = performance.now();
  const png = await cc.render(c, { template: TEMPLATE });
  const file = `${String(i + 1).padStart(2, '0')}-${c.name.replace(/[^a-z0-9]+/gi, '_').replace(/_+$/, '')}.png`;
  await fs.promises.writeFile(path.join(OUT, file), png);
  log.info(`✓ ${file}  [${c.mana}] ${c.type}  (${Math.round(performance.now() - t1)}ms)`);
  return { file, template: TEMPLATE, ...c };
});
fs.writeFileSync(path.join(OUT, 'cards.json'), JSON.stringify(manifest, null, 2));
await cc.close();
const wall = (performance.now() - t0) / 1000;
log.info(`\nRendered ${COUNT} cards in ${wall.toFixed(1)}s with ${cc.jobs} job(s) (${(wall / COUNT).toFixed(2)}s/card)`);
