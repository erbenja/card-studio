// The golden card set: the cards whose layout and pixels are kept in the baseline (golden.js), so that every renderer
// is checked against them. It covers every template × frame color × regular/legendary, with rarities that turn the holo
// stamp on (R/M) and off (C/U), each on regular and legendary cards (RARITIES); edge cases of the layout; and every Text tag Card Conjurer supports.
//
// A golden card: {id, template, card (the Renderer contract's card), art (a file; default GOLDEN_ART, null = none),
// setSymbol (a file; default the built-in one), artPlacement}. Changing a card here changes the baseline: regenerate it
// (tools/golden.js). Ids are file names.

const pad = (n) => String(n).padStart(4, '0');
const footer = (rarity, number, more = {}) => ({ rarity, number: pad(number), set: 'GLD', language: 'EN', artist: 'Placeholder', year: '2026', ...more });

// ---------- regular and borderless: every frame color, a regular and a legendary card ----------

/** [frame color, regular card, legendary card] */
const COLORS = [
  ['white', { name: 'Dawnwatch Sentinel', mana: '{1}{W}', type: 'Creature — Human Soldier', rules: 'Vigilance\nLifelink{flavor}"The night is long, but my watch is longer."', pt: '2/2' },
    { name: 'Aelira, Dawn Marshal', mana: '{2}{W}{W}', type: 'Legendary Creature — Human Knight', rules: 'Other creatures you control get +1/+1.', pt: '3/4' }],
  ['blue', { name: 'Tidal Insight', mana: '{1}{U}', type: 'Instant', rules: 'Draw two cards, then discard a card.{flavor}The tide always returns what it takes.' },
    { name: 'Merrow, Keeper of Tides', mana: '{1}{U}{U}', type: 'Legendary Creature — Merfolk Wizard', rules: 'Flying\nWhenever you cast an instant or sorcery spell, scry 1.', pt: '2/3' }],
  ['black', { name: 'Gravecall', mana: '{2}{B}', type: 'Sorcery', rules: 'Return target creature card from your graveyard to your hand. You lose 2 life.' },
    { name: 'Vharos the Unburied', mana: '{3}{B}{B}', type: 'Legendary Creature — Zombie Noble', rules: 'Deathtouch\nWhen Vharos the Unburied dies, return it to its owner\'s hand.', pt: '4/4' }],
  ['red', { name: 'Battle Counsel', mana: '{R}{R}', type: 'Sorcery', rules: 'Untap creatures you control. After this main phase, there is an additional combat phase followed by an additional main phase.\nFlashback {R}{R}{R}{R}{flavor}"Again!" — the warband\'s only order' },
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

/** Rarities of the i-th regular and legendary card: the holo stamp (R/M) and none (C/U) each on both kinds. */
const RARITIES = [['C', 'R'], ['U', 'M'], ['R', 'C'], ['M', 'U']];
const rarity = (i, k) => RARITIES[i % 4][k];

const colorCards = (template) => COLORS.flatMap(([label, regular, legendary], i) => [
  { id: `${template}-${String(i + 1).padStart(2, '0')}-${label}-regular`, template, card: { ...regular, artist: 'Placeholder', footer: footer(rarity(i, 0), 2 * i + 1) } },
  { id: `${template}-${String(i + 1).padStart(2, '0')}-${label}-legendary`, template, card: { ...legendary, artist: 'Placeholder', footer: footer(rarity(i, 1), 2 * i + 2) } },
]);

// ---------- tokens: every token color, a regular and a legendary token ----------

/** [token color, regular token, legendary token] */
const TOKENS = [
  ['W', { name: 'Soldier', type: 'Token Creature — Soldier', rules: '', pt: '1/1' },
    { name: 'Seraph of Dawn\'s Memory', type: 'Legendary Token Creature — Angel', rules: 'Flying, vigilance', pt: '4/4' }],
  ['U', { name: 'Drake', type: 'Token Creature — Drake', rules: 'Flying', pt: '2/2' },
    { name: 'Kraken of the Deep', type: 'Legendary Token Creature — Kraken', rules: 'Ward {2}\nWhenever this creature attacks, tap target creature defending player controls.', pt: '8/8' }],
  ['B', { name: 'Zombie', type: 'Token Creature — Zombie', rules: '', pt: '2/2' },
    { name: 'Lord of the Pit', type: 'Legendary Token Creature — Demon', rules: 'Flying, trample\nAt the beginning of your upkeep, sacrifice a creature other than this creature. If you can\'t, this creature deals 7 damage to you.', pt: '7/7' }],
  ['R', { name: 'Goblin', type: 'Token Creature — Goblin', rules: 'Haste', pt: '1/1' },
    { name: 'Ragavan', type: 'Legendary Token Creature — Monkey', rules: 'Whenever Ragavan deals combat damage to a player, create a Treasure token.', pt: '2/1' }],
  ['G', { name: 'Beast', type: 'Token Creature — Beast', rules: '', pt: '3/3' },
    { name: 'Elder Wurm', type: 'Legendary Token Creature — Wurm', rules: 'Trample', pt: '6/6' }],
  ['M', { name: 'Spirit Warrior', type: 'Token Creature — Spirit Warrior', rules: 'This creature\'s power and toughness are each equal to the number of creatures you control.', pt: '*/*' },
    { name: 'The Twin Envoys', type: 'Legendary Token Creature — Human Advisor', rules: 'Flying', pt: '3/3' }],
  ['A', { name: 'Treasure', type: 'Token Artifact — Treasure', rules: '{T}, Sacrifice this artifact: Add one mana of any color.' },
    { name: 'The Brass Blade', type: 'Legendary Token Artifact — Equipment', rules: 'Equipped creature gets +2/+0.\nEquip {2}' }],
  ['L', { name: 'Wastes', type: 'Token Land', rules: '{T}: Add {C}.' },
    { name: 'The Sunken Keep', type: 'Legendary Token Land', rules: '{T}: Add {U} or {B}.' }],
];

const tokenCards = (template) => TOKENS.flatMap(([color, regular, legendary], i) => [
  { id: `${template}-${color}-regular`, template, card: { ...regular, mana: '', tokenColor: color, tokenText: '', artist: 'Placeholder', footer: footer(rarity(i, 0), 2 * i + 1) } },
  { id: `${template}-${color}-legendary`, template, card: { ...legendary, mana: '', tokenColor: color, tokenText: '', artist: 'Placeholder', footer: footer(rarity(i, 1), 2 * i + 2) } },
]);

// ---------- full-art token rules box: auto (the smallest box the text fits) and each one chosen ----------

const TOKEN_TEXTS = {
  none: '',
  short: 'Flying',
  regular: 'Flying\nWhen this creature enters, draw a card, then discard a card.\nWard {1}',
  tall: 'Flying, vigilance, lifelink\nWhen this creature enters, return up to one target creature card from your graveyard to your hand.\nAt the beginning of your end step, if you gained life this turn, put a +1/+1 counter on each creature you control.',
};
const tokenTextCards = [
  ...Object.entries(TOKEN_TEXTS).map(([size, rules], i) => ({ id: `token-full-auto-${size}`, template: 'token-full',
    card: { name: 'Spirit', mana: '', type: 'Token Creature — Spirit', rules, pt: '1/1', tokenColor: 'W', tokenText: '', artist: 'Placeholder', footer: footer('C', 20 + i) } })),
  ...Object.keys(TOKEN_TEXTS).map((size, i) => ({ id: `token-full-chosen-${size}`, template: 'token-full',
    card: { name: 'Spirit', mana: '', type: 'Token Creature — Spirit', rules: TOKEN_TEXTS.short, pt: '1/1', tokenColor: 'U', tokenText: size, artist: 'Placeholder', footer: footer('C', 30 + i) } })),
];

// ---------- edge cases of the layout ----------

const LONG_RULES = 'Trample, vigilance, reach, haste, lifelink, deathtouch, menace, hexproof\nWhen this creature enters, draw a card for each creature you control with power 4 or greater. Then put a +1/+1 counter on each of them.';
const LONG_NAME = { name: 'Bartholomew Vanderguilde, Unending Archivist', mana: '{3}{W}{U}{B}', type: 'Legendary Creature — Human Wizard', rules: 'Whenever you draw a card, scry 1.', pt: '4/6' };
const edge = (id, card, more = {}) => ({ id, template: 'regular', ...more, card: { artist: 'Placeholder', footer: footer('C', 100), ...card } });

const edgeCards = [
  edge('pt-avoided', { name: 'Big', mana: '{G}', type: 'Creature — Beast', pt: '4/4', rules: LONG_RULES }),
  edge('pt-avoided-borderless', { name: 'Big', mana: '{G}', type: 'Creature — Beast', pt: '4/4', rules: LONG_RULES }, { template: 'borderless' }),
  edge('pt-avoided-rare', { name: 'Big', mana: '{G}', type: 'Creature — Beast', pt: '4/4', rules: LONG_RULES, footer: footer('R', 101) }),
  edge('long-name', LONG_NAME),
  edge('long-name-borderless', LONG_NAME, { template: 'borderless' }),
  edge('long-name-no-cost', { ...LONG_NAME, mana: '', type: 'Legendary Artifact', pt: '' }),
  edge('roll-table', { name: 'Wild Magic Surge', mana: '{2}{R}', type: 'Sorcery', rules: 'Roll a d20.\n{roll1—9} | Wild Magic Surge deals 2 damage to any target.\n{roll10—19} | It deals 4 damage instead.\n{rollcolor#e8d9b5}{roll20} | It deals 8 damage instead.' }),
  edge('flavor-only', { name: 'Grizzled Bear', mana: '{1}{G}', type: 'Creature — Bear', rules: '{flavor}It has seen many winters, and eaten most of them.', pt: '2/2' }),
  edge('reminder-and-ability-word', { name: 'Tectonic Scout', mana: '{2}{G}', type: 'Creature — Elf Scout', rules: 'Landfall — Whenever a land enters under your control, this creature gets +2/+2 until end of turn.\nWard {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)', pt: '2/2' }),
  edge('untap-symbol', { name: 'Gear Twister', mana: '{1}{U}', type: 'Artifact Creature — Construct', rules: '{Q}: Tap target artifact.', pt: '1/1' }),
  edge('phyrexian', { name: 'Phyrexian Ravager', mana: '{1}{G}{W/P}', type: 'Creature — Phyrexian Beast', rules: 'Trample', pt: '3/3', footer: footer('M', 102) }),
  edge('hybrid-phyrexian', { name: 'Shatter Oil', mana: '{G/W/P}', type: 'Instant', rules: 'Destroy target artifact.' }),
  edge('snow', { name: 'Glacial Sentry', mana: '{1}{U}', type: 'Snow Creature — Snowman', rules: 'Ward {1}', pt: '1/3' }),
  edge('snow-land', { name: 'Frozen Isle', mana: '', type: 'Basic Snow Land — Island', rules: '({T}: Add {U}.)' }),
  edge('nyx-legendary', { name: 'Thassa, Tide God', mana: '{1}{W}{U}', type: 'Legendary Enchantment Creature — God', rules: 'Flying', pt: '4/5', footer: footer('M', 103) }),
  edge('nyx-mono', { name: 'Doomed Oracle', mana: '{2}{B}', type: 'Enchantment Creature — Human Cleric', rules: 'Bestow {4}{B}', pt: '2/2' }),
  edge('nyx-mono-borderless', { name: 'Doomed Oracle', mana: '{2}{B}', type: 'Enchantment Creature — Human Cleric', rules: 'Bestow {4}{B}', pt: '2/2' }, { template: 'borderless' }),
  edge('nyx-hybrid', { name: 'Grove Spirit', mana: '{G/W}{G/W}', type: 'Enchantment Creature — Spirit', rules: 'Vigilance', pt: '2/2' }),
  edge('dual-land', { name: 'Misty Bog', mana: '', type: 'Land — Island Swamp', rules: '({T}: Add {U} or {B}.){flavor}Mountain mist.', footer: footer('R', 104) }),
  edge('tri-land', { name: 'Savage Crossing', mana: '', type: 'Legendary Land', rules: '{T}: Add {R}, {G}, or {W}.' }),
  edge('fetch-land', { name: 'Wooded Path', mana: '', type: 'Land', rules: 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.' }),
  edge('vehicle', { name: 'Iron Hauler', mana: '{3}', type: 'Artifact — Vehicle', rules: 'Crew 2', pt: '5/5' }),
  edge('holo-design', { name: 'Radiant Seer', mana: '{2}{W}', type: 'Creature — Human Cleric', rules: 'Lifelink', pt: '2/3', holoStamp: 'design', footer: footer('R', 105) }),
  edge('holo-none', { name: 'Radiant Seer', mana: '{2}{W}', type: 'Creature — Human Cleric', rules: 'Lifelink', pt: '2/3', holoStamp: 'none', footer: footer('M', 106) }),
  edge('holo-hybrid', { name: 'Brakka, Ember Druid', mana: '{1}{R/G}{R/G}', type: 'Legendary Creature — Troll Shaman', rules: 'Haste', pt: '3/3', footer: footer('R', 107) }),
  edge('footer-full', { name: 'Gravecall', mana: '{2}{B}', type: 'Sorcery', rules: 'Return target creature card from your graveyard to your hand.', footer: footer('U', 108, { note: 'Proxy', copyright: 'Not for sale' }) }),
  edge('no-footer', { name: 'Thornback Boar', mana: '{2}{G}', type: 'Creature — Boar', rules: 'Trample', pt: '4/2', footer: null, artist: '' }),
  edge('no-footer-borderless', { name: 'Thornback Boar', mana: '{2}{G}', type: 'Creature — Boar', rules: 'Trample', pt: '4/2', footer: null, artist: '' }, { template: 'borderless' }),
  edge('no-footer-token', { name: 'Beast', mana: '', type: 'Token Creature — Beast', rules: '', pt: '3/3', tokenColor: 'G', tokenText: '', footer: null, artist: '' }, { template: 'token' }),
  edge('custom-set-symbol', { name: 'Feral Idol', mana: '{3}', type: 'Artifact', rules: '{T}: Add {C}.', footer: footer('R', 109) }, { setSymbol: 'set-symbols/studio/frame-rare.svg' }),
  edge('no-art', { name: 'Hollow Rebuke', mana: '{U}', type: 'Instant', rules: 'Counter target spell.' }, { art: null }),
  edge('hand-placed-art', { name: 'Sunken Wanderer', mana: '{3}{U}', type: 'Creature — Merfolk', rules: 'Islandwalk', pt: '3/2' }, { artPlacement: { x: 0.03, y: 0.06, scale: 1.6 } }),
  edge('hand-placed-art-borderless', { name: 'Sunken Wanderer', mana: '{3}{U}', type: 'Creature — Merfolk', rules: 'Islandwalk', pt: '3/2' }, { template: 'borderless', artPlacement: { x: -0.1, y: 0, scale: 2.5 } }),
  edge('hand-placed-art-token', { name: 'Drake', mana: '', type: 'Token Creature — Drake', rules: 'Flying', pt: '2/2', tokenColor: 'U', tokenText: '' }, { template: 'token-full', artPlacement: { x: 0.2, y: 0.1, scale: 1.2 } }),
  edge('rules-scale-large', { name: 'Tidal Insight', mana: '{1}{U}', type: 'Instant', rules: 'Draw two cards, then discard a card.', rulesScale: 1.4 }),
  edge('rules-scale-small', { name: 'Battle Counsel', mana: '{R}{R}', type: 'Sorcery', rules: LONG_RULES, rulesScale: 0.6 }),
  edge('many-mana-symbols', { name: 'Prismatic Font', mana: '{X}{W}{U}{B}{R}{G}', type: 'Sorcery', rules: 'Costs: {0}{1}{2}{3}{4}{5}{6}{7}{8}{9}{10}{11}{12}{13}{14}{15}{16}{20}{X}{Y}{Z}{C}{S}{E}{T}{Q}\nHybrid: {W/U}{U/B}{B/R}{R/G}{G/W}{W/B}{U/R}{B/G}{R/W}{G/U}{2/W}{2/U}{2/B}{2/R}{2/G}{C/W}\nPhyrexian: {W/P}{U/P}{B/P}{R/P}{G/P}{W/U/P}{B/G/P}{H}' }),
];

// ---------- Text tags: every tag Card Conjurer's text engine supports, at least once ----------

const tag = (id, card) => edge(`tags-${id}`, card);
const tagCards = [
  tag('formatting', { name: 'Formatting', mana: '{1}{W}', type: 'Sorcery', rules: 'Plain, {i}italic{/i} and {bold}bold{/bold}.{line}{center}Centered.{lns}{right}Right.{linenospace}{left}{justify-center}Justified center.{justify-right} Right.{justify-left}{line}{indent}Indented text that runs long enough to wrap onto another line.{/indent}{bar}{lns}{fixtextalign}~ and {cardname} name this card.//A new line {-} and a dash.' }),
  tag('fonts', { name: 'Fonts and colors', mana: '{1}{U}', type: 'Sorcery', rules: '{fontbelerenb}Beleren,{fontmplantin} back. {fontsize12}Bigger,{fontsize-12} back. {fontcolor#b00000}Red,{fontcolorblack} black. {kerning6}Spaced{kerning0} out.{line}{fontsize7pt}Seven points.' }),
  tag('moves', { name: 'Moved text', mana: '{1}{B}', type: 'Sorcery', rules: 'Up{up20} down{down20} in line{upinline15} back{upinline-15}.{line}Left{left30} and right{right60} moved.' }),
  tag('effects', { name: 'Outlines and shadows', mana: '{1}{R}', type: 'Sorcery', rules: '{outline6}{outlinecolor#ffffff}Outlined{outline0} text.{line}{shadowcolor#808080}{shadow6}Shadow,{shadowblur8} blurred,{shadowx4}{shadowy10} moved.{shadow0}{shadowblur0} Plain.' }),
  tag('arc', { name: 'Curved text', mana: '{1}{G}', type: 'Sorcery', rules: '{arcradius1200}{arcstart-0.4}This rules text runs along an arc.' }),
  tag('rotate', { name: 'Rotated text', mana: '{2}', type: 'Artifact', rules: '{rotate8}This rules text is turned.' }),
  tag('savex', { name: 'Saved positions', mana: '{W}{U}', type: 'Sorcery', rules: 'Start {savex}here.{line}{loadx}Lined up.{line}Then {savex2}there.{line}{loadx2}Lined up again.' }),
  tag('shift', { name: 'Shifted P/T', mana: '{3}{G}', type: 'Creature — Beast', rules: '{permashift4,6}Shifted for good.', pt: '{ptshift0.01,0.005}4/4' }),
  tag('conditionalcolor', { name: 'Conditional color', mana: '{2}{W}', type: 'Sorcery', rules: '{conditionalcolor:white_frame:#a00000}Red on a white frame.{fontcolorblack} {conditionalcolor:blue_frame:#0000a0}Black on this one.' }),
  tag('mana', { name: 'Colored mana', mana: '{2}{B}{R}', type: 'Sorcery', rules: '{manacolor#c00000}{W}{U}{manacolordefault} {B}{R}.\n{planechase} Whenever chaos ensues, draw a card.' }),
  tag('oldflavor', { name: 'Old flavor', mana: '{2}{G}', type: 'Sorcery', rules: 'Draw a card.{oldflavor}Flavor without a bar.' }),
  tag('divider', { name: 'Divider', mana: '{2}{U}', type: 'Instant', rules: 'Draw a card.{divider}Scry 2.///Flavor after three slashes.' }),
  tag('elemid', { name: 'Grim Tutor of {elemidinfo-set}', mana: '{1}{B}{B}', type: 'Sorcery', rules: 'Search your library for a card, put it into your hand. Then shuffle.{elemidinfo-number}' }),
];

/** Every golden card, by id. */
export const GOLDEN = [
  ...colorCards('regular'), ...colorCards('borderless'),
  ...tokenCards('token'), ...tokenCards('token-full'), ...tokenCards('token-borderless'),
  ...tokenTextCards, ...edgeCards, ...tagCards,
];

const ids = GOLDEN.map((g) => g.id);
if (new Set(ids).size !== ids.length) throw new Error('golden card ids must be unique');
