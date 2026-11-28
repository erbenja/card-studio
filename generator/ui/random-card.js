// Random starter cards for "New card": a name, cost, type line, rules text, P/T and sometimes flavor that fit
// together (color-appropriate keywords and effects, P/T and effect size scaled to the mana value), written in current
// Oracle templating ("this creature", one ability per line, keywords first).

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const chance = (p) => Math.random() < p;
const int = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const COLORS = {
  W: {
    keywords: ['flying', 'vigilance', 'lifelink', 'first strike'],
    races: ['Human', 'Angel', 'Kor', 'Cat', 'Bird', 'Dwarf'], classes: ['Soldier', 'Cleric', 'Knight', 'Monk'],
    triggers: ['When this creature enters, you gain {n} life.', 'Whenever another creature you control enters, you gain 1 life.',
      'When this creature enters, create a 1/1 white Soldier creature token.'],
    spells: ['Destroy target attacking or blocking creature.', 'You gain {n2} life.', 'Creatures you control get +1/+1 until end of turn.',
      'Exile target creature with power {n2} or greater.', 'Create two 1/1 white Soldier creature tokens.'],
    enchant: ['Creatures you control get +1/+0.', 'Whenever a creature you control dies, you gain 1 life.'],
    adj: ['Radiant', 'Dawnward', 'Valiant', 'Sunlit', 'Hallowed', 'Steadfast'],
  },
  U: {
    keywords: ['flying', 'flash', 'ward {2}'],
    races: ['Merfolk', 'Human', 'Sphinx', 'Elemental', 'Bird', 'Faerie'], classes: ['Wizard', 'Rogue', 'Advisor', 'Scout'],
    triggers: ['When this creature enters, draw a card.', 'When this creature enters, scry {n}.',
      'Whenever you cast an instant or sorcery spell, this creature gets +1/+1 until end of turn.'],
    spells: ['Counter target spell.', 'Draw {N} cards.', 'Return target creature to its owner\'s hand.',
      'Tap target creature. It doesn\'t untap during its controller\'s next untap step.', 'Scry {n}, then draw a card.'],
    enchant: ['At the beginning of your upkeep, scry 1.', 'Whenever you cast your second spell each turn, draw a card.'],
    adj: ['Tidal', 'Mistveiled', 'Azure', 'Pondering', 'Drifting', 'Unseen'],
  },
  B: {
    keywords: ['deathtouch', 'menace', 'lifelink'],
    races: ['Zombie', 'Vampire', 'Human', 'Horror', 'Rat', 'Demon'], classes: ['Warlock', 'Rogue', 'Assassin', 'Cleric'],
    triggers: ['When this creature enters, each opponent loses {n} life and you gain {n} life.', 'When this creature dies, draw a card.',
      'When this creature enters, target opponent discards a card.'],
    spells: ['Destroy target creature.', 'Target creature gets -{n2}/-{n2} until end of turn.', 'Return target creature card from your graveyard to your hand.',
      'Target opponent discards two cards.', 'Each opponent loses {n2} life and you gain {n2} life.'],
    enchant: ['Whenever a creature you control dies, each opponent loses 1 life.', 'At the beginning of your end step, you lose 1 life and draw a card.'],
    adj: ['Grim', 'Gloomborn', 'Hollow', 'Dread', 'Ashen', 'Withering'],
  },
  R: {
    keywords: ['haste', 'first strike', 'menace', 'trample'],
    races: ['Goblin', 'Human', 'Dragon', 'Elemental', 'Devil', 'Minotaur'], classes: ['Warrior', 'Shaman', 'Berserker', 'Pirate'],
    triggers: ['When this creature enters, it deals {n} damage to any target.', 'Whenever this creature attacks, it gets +1/+0 until end of turn.',
      'When this creature dies, it deals 1 damage to each opponent.'],
    spells: ['Deals {n2} damage to any target.', 'Deals {n} damage to each creature.', 'Creatures you control get +{n}/+0 and gain haste until end of turn.',
      'Destroy target artifact.', 'Exile the top two cards of your library. Until end of turn, you may play those cards.'],
    enchant: ['Whenever you cast an instant or sorcery spell, this enchantment deals 1 damage to each opponent.', 'Creatures you control have haste.'],
    adj: ['Blazing', 'Emberclad', 'Reckless', 'Searing', 'Thundering', 'Molten'],
  },
  G: {
    keywords: ['trample', 'reach', 'vigilance', 'hexproof'],
    races: ['Elf', 'Beast', 'Wolf', 'Treefolk', 'Human', 'Spider'], classes: ['Druid', 'Ranger', 'Warrior', 'Shaman'],
    triggers: ['When this creature enters, you may search your library for a basic land card, reveal it, put it into your hand, then shuffle.',
      'When this creature enters, put a +1/+1 counter on target creature.', '{T}: Add {G}.'],
    spells: ['Target creature gets +{n2}/+{n2} until end of turn.', 'Target creature you control fights target creature you don\'t control.',
      'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.', 'Put two +1/+1 counters on target creature.',
      'Destroy target artifact or enchantment.'],
    enchant: ['Creatures you control get +1/+1.', 'Whenever a land you control enters, you gain 1 life.'],
    adj: ['Wildgrown', 'Mossy', 'Thornback', 'Verdant', 'Rootbound', 'Primal'],
  },
};
const NOUN = {
  creature: ['Sentinel', 'Stalker', 'Warden', 'Wanderer', 'Herald', 'Seeker', 'Prowler', 'Keeper', 'Champion', 'Outcast'],
  Instant: ['Rebuke', 'Gambit', 'Reversal', 'Strike', 'Insight', 'Ambush'],
  Sorcery: ['Ritual', 'Upheaval', 'Harvest', 'Summons', 'Decree', 'Reckoning'],
  Enchantment: ['Oath', 'Covenant', 'Sanctum', 'Omen', 'Pact', 'Dominion'],
  Artifact: ['Idol', 'Lantern', 'Engine', 'Compass', 'Reliquary', 'Talisman'],
};
const ARTIFACTS = ['{T}: Add one mana of any color.', '{2}, {T}: Draw a card, then discard a card.',
  '{1}, {T}, Sacrifice this artifact: You gain 3 life.', 'Equipped creature gets +2/+0.\nEquip {2}'];
const FLAVOR = ['"Every legend begins with a single step."', '"Stand your ground, and the ground stands with you."',
  'Few saw it coming. Fewer lived to describe it.', '"The old ways are not forgotten. Only waiting."',
  'Its arrival was heralded by silence.', '"Strength is not given. It is taken."'];

/** Mana cost for `mv` (1–6) in the colors given: colored pips first, generic for the rest, written generic-first. */
function cost(mv, colors) {
  const pips = colors.length > 1 ? colors : Array(Math.min(mv, mv >= 4 && chance(0.5) ? 2 : 1)).fill(colors[0]);
  const generic = Math.max(0, mv - pips.length);
  return (generic ? `{${generic}}` : '') + pips.map((c) => `{${c}}`).join('');
}
const fill = (text, mv) => text.replace(/\{n\}/g, String(Math.max(1, Math.ceil(mv / 2))))
  .replace(/\{n2\}/g, String(Math.max(2, mv)))
  .replace(/\{N\}/g, NUM[Math.max(2, Math.min(3, mv - 1))]);

/** Random card fields: name, mana, type, oracle, flavor, pt. */
export function randomCard() {
  const kind = pick(['creature', 'creature', 'creature', 'creature', 'creature', 'Instant', 'Instant', 'Sorcery', 'Sorcery', 'Enchantment', 'Artifact']);
  const colors = kind === 'Artifact' ? [] : chance(0.15) ? [...new Set([pick('WUBRG'), pick('WUBRG')])] : [pick('WUBRG')];
  const c = COLORS[colors[0]] || COLORS.W;
  const mv = Math.max(colors.length, kind === 'creature' ? int(1, 6) : int(1, 4)); // a two-color card costs at least two
  const card = { name: '', mana: colors.length ? cost(mv, colors) : `{${mv}}`, type: '', oracle: '', flavor: '', pt: '' };

  if (kind === 'creature') {
    const legendary = mv >= 4 && chance(0.2);
    card.type = `${legendary ? 'Legendary ' : ''}Creature — ${pick(c.races)} ${pick(c.classes)}`;
    const p = Math.max(1, mv + int(-1, 1)), t = Math.max(1, mv + int(-1, 1));
    card.pt = `${p}/${t}`;
    const kw = [...new Set(Array.from({ length: mv >= 3 && chance(0.4) ? 2 : 1 }, () => pick(c.keywords)))];
    const lines = [cap(kw.join(', '))];
    if (mv >= 2 && chance(0.6)) lines.push(fill(pick(c.triggers), mv));
    card.oracle = lines.join('\n');
    card.name = legendary ? `${pick(['Asha', 'Torvin', 'Lysa', 'Kaelen', 'Mirel', 'Odran'])}, ${pick(c.adj)} ${pick(NOUN.creature)}` : `${pick(c.adj)} ${pick(NOUN.creature)}`;
  } else if (kind === 'Artifact') {
    const equip = chance(0.35);
    card.type = equip ? 'Artifact — Equipment' : 'Artifact';
    card.oracle = equip ? ARTIFACTS[3] : pick(ARTIFACTS.slice(0, 3));
    card.name = `${pick(['Ancient', 'Gilded', 'Runed', 'Clockwork', 'Forgotten'])} ${equip ? pick(['Blade', 'Gauntlet', 'Mantle']) : pick(NOUN.Artifact)}`;
  } else {
    card.type = kind;
    card.name = `${pick(c.adj)} ${pick(NOUN[kind])}`;
    if (kind === 'Enchantment') card.oracle = pick(c.enchant);
    else {
      const fits = c.spells.filter((t) => kind === 'Instant' || !/Counter target|attacking or blocking/.test(t)); // instant-speed only
      const text = fill(pick(fits), mv);
      card.oracle = text.startsWith('Deals ') ? `${card.name} deals ${text.slice(6)}` : text; // spells say their own name
    }
  }
  if (chance(0.5) && card.oracle.length < 90) card.flavor = pick(FLAVOR);
  return card;
}
