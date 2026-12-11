// Render a showcase of a frame template: every frame color, each as a regular and a legendary card,
// plus a contact sheet. Colors and crowns are picked from mana cost / type (src/domain/card-layout.js pickFrames).
// Each card gets a collector footer and set symbol; rarities cycle C/U (regular) and R/M (legendary, holo stamp).
//
// Usage: node cli/examples.js <art image> [--template borderless] [--out examples/<template>] [--jobs N] [--renderer NAME]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { openRenderer } from '../src/renderers/index.js';
import { TEMPLATES, CARD_SIZE } from '../src/domain/templates.js';
import { mapLimit, defaultRenderJobs } from '../src/util/pool.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('examples', { plain: true });

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const template = opt('--template', 'borderless');
const jobs = parseInt(opt('--jobs', String(defaultRenderJobs())), 10);
const renderer = opt('--renderer', undefined);
const outDir = path.resolve(opt('--out', path.join('examples', template)));
const artPath = args[0] && path.resolve(args[0]);
if (!artPath || !TEMPLATES[template]) {
  log.error(`Usage: node cli/examples.js <art image> [--template ${Object.keys(TEMPLATES).join('|')}] [--out <dir>] [--jobs N] [--renderer NAME]`);
  process.exit(1);
}

// [label, regular card, legendary card]
const SETS = [
  ['white', { name: 'Dawnwatch Sentinel', mana: '{1}{W}', type: 'Creature — Human Soldier', rules: 'Vigilance\nLifelink{flavor}"The night is long, but my watch is longer."', pt: '2/2' },
    { name: 'Aelira, Dawn Marshal', mana: '{2}{W}{W}', type: 'Legendary Creature — Human Knight', rules: 'Other creatures you control get +1/+1.', pt: '3/4' }],
  ['blue', { name: 'Tidal Insight', mana: '{1}{U}', type: 'Instant', rules: 'Draw two cards, then discard a card.{flavor}The tide always returns what it takes.' },
    { name: 'Merrow, Keeper of Tides', mana: '{1}{U}{U}', type: 'Legendary Creature — Merfolk Wizard', rules: 'Flying\nWhenever you cast an instant or sorcery spell, scry 1.', pt: '2/3' }],
  ['black', { name: 'Gravecall', mana: '{2}{B}', type: 'Sorcery', rules: 'Return target creature card from your graveyard to your hand. You lose 2 life.' },
    { name: 'Vharos the Unburied', mana: '{3}{B}{B}', type: 'Legendary Creature — Zombie Noble', rules: 'Deathtouch\nWhen Vharos the Unburied dies, return it to its owner\'s hand.', pt: '4/4' }],
  ['red', { name: 'Battle Counsel', mana: '{R}{R}', type: 'Sorcery', rules: 'Untap creatures you control. After this main phase, there is an additional combat phase followed by an additional main phase.\nFlashback {R}{R}{R}{R}{flavor}"3x skinny bitch boys?" — Roy ordering potions (or prostitutes)' },
    { name: 'Roy, Potion Master', mana: '{2}{R}', type: 'Legendary Creature — Human Advisor', rules: 'Haste\n{T}: Add {R}{R}. Spend this mana only on instant and sorcery spells.', pt: '2/3' }],
  ['green', { name: 'Thornback Boar', mana: '{2}{G}', type: 'Creature — Boar', rules: 'Trample', pt: '4/2' },
    { name: 'Ysolde, Grove Warden', mana: '{2}{G}{G}', type: 'Legendary Creature — Elf Druid', rules: 'Reach\nLands you control have "{T}: Add one mana of any color."{flavor}Every root remembers who planted it.', pt: '3/5' }],
  ['gold', { name: 'Warband Rally', mana: '{1}{B}{R}{G}', type: 'Instant', rules: 'Creatures you control get +2/+0 and gain trample until end of turn.' },
    { name: 'Kethra, Warlord of Ash', mana: '{1}{B}{R}{G}', type: 'Legendary Creature — Orc Warrior', rules: 'Menace\nAt the beginning of combat on your turn, creatures you control get +1/+0 until end of turn.{flavor}"Burn the maps. We march by the smoke."', pt: '5/4' }],
  ['two-color', { name: 'Skyward Pact', mana: '{W}{U}', type: 'Enchantment', rules: 'Creatures you control with flying get +1/+1.' },
    { name: 'Selis and Oren, Twin Envoys', mana: '{1}{W}{U}', type: 'Legendary Creature — Human Advisor', rules: 'Flying\nWhen Selis and Oren enters, draw a card.', pt: '3/3' }],
  ['hybrid', { name: 'Wildfire Cub', mana: '{R/G}{R/G}', type: 'Creature — Cat', rules: 'Haste', pt: '3/2' },
    { name: 'Brakka, Ember Druid', mana: '{1}{R/G}{R/G}', type: 'Legendary Creature — Troll Shaman', rules: 'Whenever a land enters under your control, Brakka deals 1 damage to each opponent.', pt: '3/3' }],
  ['artifact', { name: 'Clockwork Sentry', mana: '{3}', type: 'Artifact Creature — Construct', rules: 'Defender\n{2}: Clockwork Sentry gets +2/+0 until end of turn.', pt: '1/5' },
    { name: 'The Brass Compass', mana: '{2}', type: 'Legendary Artifact', rules: '{T}: Add one mana of any color.\n{3}, {T}: Draw a card.{flavor}It points not north, but toward whatever you lack.' }],
  ['colorless', { name: 'Hollow Drifter', mana: '{5}{C}', type: 'Creature — Eldrazi Drone', rules: 'Devoid\nWhen Hollow Drifter enters, exile target nonland permanent.', pt: '5/5' },
    { name: 'Ulgrath, the Endless Void', mana: '{8}', type: 'Legendary Creature — Eldrazi', rules: 'When you cast this spell, take an extra turn after this one.\nAnnihilator 2', pt: '10/10' }],
  ['land', { name: 'Smoldering Grove', mana: '', type: 'Land', rules: '{T}: Add {R} or {G}.\nSmoldering Grove enters tapped.{flavor}The fire never dies here; it only sleeps.' },
    { name: 'The War Tent', mana: '', type: 'Legendary Land', rules: '{T}: Add {C}.\n{1}{R}, {T}: Target creature gains haste until end of turn.' }],
];

fs.mkdirSync(outDir, { recursive: true });
const items = SETS.flatMap(([label, regular, legendary], i) => [['regular', regular], ['legendary', legendary]]
  .map(([kind, c], k) => ({
    c: { ...c, footer: { rarity: kind === 'regular' ? 'CU'[i % 2] : 'RM'[i % 2], number: String(2 * i + k + 1).padStart(4, '0'), set: 'CUS', language: 'EN', artist: 'Placeholder', year: String(new Date().getFullYear()) } },
    file: `${String(i + 1).padStart(2, '0')}-${label}-${kind}.png`,
  })));
const cc = await openRenderer({ renderer, jobs });
const files = await mapLimit(items, cc.jobs, async ({ c, file }) => {
  await fs.promises.writeFile(path.join(outDir, file), await cc.render({ ...c, artist: 'Placeholder' }, { artPath, template }));
  log.info(`✓ ${file}  ${c.mana} | ${c.type} | ${c.footer.rarity}`);
  return file;
});
await cc.close();

// contact sheet: one row per color, regular left / legendary right, rows wrapped into columns of pairs
const tw = 400, th = Math.round(tw * CARD_SIZE[1] / CARD_SIZE[0]), gap = 16, perRow = 6;
const rows = Math.ceil(files.length / perRow);
const tiles = await Promise.all(files.map((f) => sharp(path.join(outDir, f)).resize(tw, th).toBuffer()));
await sharp({ create: { width: perRow * (tw + gap) + gap, height: rows * (th + gap) + gap, channels: 3, background: '#2b2b2b' } })
  .composite(tiles.map((input, i) => ({ input, left: gap + (i % perRow) * (tw + gap), top: gap + Math.floor(i / perRow) * (th + gap) })))
  .png().toFile(path.join(outDir, 'contact-sheet.png'));
log.info(`\nRendered ${files.length} cards + contact-sheet.png to ${outDir}`);
