// Tokens a card's rules text creates ("create a 1/1 green Zesty Human creature token with lifelink"), turned into token
// cards: name, type line, P/T, color and abilities, the way printed tokens show them. Pure functions.
//
// Printed tokens: name = the subtypes ("Zesty Human") unless the text names it; type line starts with "Token"
// ("Token Creature — Zesty Human"); color from the text; "with …" becomes the rules text, keywords on one line
// ("Flying, lifelink") and quoted abilities on their own lines. Predefined tokens (Treasure, Food, Clue…) get their
// standard rules text.

const COLOR = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const CARD_TYPES = ['artifact', 'enchantment', 'land', 'creature', 'battle', 'planeswalker'];
const ORDER = ['Kindred', 'Artifact', 'Enchantment', 'Land', 'Creature', 'Battle', 'Planeswalker'];
export const PREDEFINED = {
  Treasure: { type: 'Token Artifact — Treasure', oracle: '{T}, Sacrifice this artifact: Add one mana of any color.' },
  Food: { type: 'Token Artifact — Food', oracle: '{2}, {T}, Sacrifice this artifact: You gain 3 life.' },
  Clue: { type: 'Token Artifact — Clue', oracle: '{2}, Sacrifice this artifact: Draw a card.' },
  Blood: { type: 'Token Artifact — Blood', oracle: '{1}, {T}, Discard a card, Sacrifice this artifact: Draw a card.' },
  Gold: { type: 'Token Artifact — Gold', oracle: 'Sacrifice this artifact: Add one mana of any color.' },
  Map: { type: 'Token Artifact — Map', oracle: '{1}, {T}, Sacrifice this artifact: Target creature you control explores. Activate only as a sorcery.' },
  Powerstone: { type: 'Token Artifact — Powerstone', oracle: '{T}: Add {C}. This mana can\'t be spent to cast a nonartifact spell.' },
};
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
const NUMBER = '(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|that many|\\d+)';

/** "with flying and lifelink" / "with \"{T}: Add {G}.\"" → rules text lines. */
function abilities(withText) {
  if (!withText) return '';
  const quoted = [...withText.matchAll(/"([^"]+)"/g)].map((m) => m[1].trim());
  const plain = withText.replace(/"[^"]*"/g, '').replace(/\b(?:and|,)\s*$/i, '');
  const keywords = plain.split(/,\s*(?:and\s+)?|\s+and\s+/i).map((k) => k.trim()).filter(Boolean);
  const lines = [];
  if (keywords.length) lines.push(keywords.map((k, i) => (i ? k.toLowerCase() : cap(k.toLowerCase()))).join(', '));
  return [...lines, ...quoted].join('\n');
}

/** Every token the text creates, once each: [{ name, type, pt, tokenColor, oracle, phrase }]. */
export function tokensInText(text) {
  const found = new Map();
  // "create|and [Name, ]a [tapped] [legendary] P/T colors [legendary] Subtypes types token[s] [named N] [with …]"
  const re = new RegExp(`(?:\\bcreates?|\\band)\\s+(?:([A-Z][^,.]*?),\\s+)?${NUMBER}\\s+(?:tapped\\s+)?(?:(?:and\\s+)?attacking\\s+)?(legendary\\s+)?(?:(\\d+|x|\\*)/(\\d+|x|\\*)\\s+)?((?:(?:white|blue|black|red|green|colorless)(?:,\\s*|\\s+and\\s+|\\s+))*)(legendary\\s+)?([a-z][\\w' -]*?)\\s+tokens?(?:\\s+named\\s+([^.,"]+?))?(?:\\s+with\\s+((?:"[^"]*"|(?!\\s+and\\s+${NUMBER}\\s)[^."])+))?(?=[.;]|,\\s|\\s+(?:and|for|that|where|then|attached|under)\\b|$)`, 'gi');
  for (const m of String(text || '').matchAll(re)) {
    const [phrase, nameFirst, legendary1, power, toughness, colorWords, legendary2, body, namedAfter, withText] = m;
    const legendary = legendary1 || legendary2, named = nameFirst || namedAfter;
    const words = body.trim().split(/\s+/);
    const types = words.filter((w) => CARD_TYPES.includes(w.toLowerCase())).map((w) => cap(w.toLowerCase()));
    const subs = words.filter((w) => !CARD_TYPES.includes(w.toLowerCase()) && !/^(?:token|tokens)$/i.test(w)).map(cap);
    // predefined artifact tokens ("a Treasure token", "a Food token")
    if (!types.length && subs.length === 1 && PREDEFINED[subs[0]]) {
      const p = PREDEFINED[subs[0]];
      found.set(subs[0], { name: subs[0], type: p.type, pt: '', tokenColor: 'A', oracle: p.oracle, phrase: phrase.trim() });
      continue;
    }
    if (!types.length) continue; // not a token description we understand
    const colors = [...new Set((colorWords.match(/white|blue|black|red|green/gi) || []).map((c) => COLOR[c.toLowerCase()]))];
    const tokenColor = colors.length > 1 ? 'M' : colors[0] || (types.includes('Land') && !types.includes('Creature') ? 'L' : 'A');
    const orderedTypes = ORDER.filter((t) => types.includes(t));
    const type = `Token ${legendary ? 'Legendary ' : ''}${orderedTypes.join(' ')}${subs.length ? ` — ${subs.join(' ')}` : ''}`;
    const name = named ? named.trim() : subs.join(' ') || orderedTypes.join(' ');
    const token = { name, type, pt: power ? `${power.toUpperCase()}/${toughness.toUpperCase()}` : '', tokenColor, oracle: abilities(withText), phrase: phrase.trim() };
    const key = JSON.stringify([token.name, token.type, token.pt, token.tokenColor, token.oracle]);
    if (!found.has(key)) found.set(key, token);
  }
  return [...found.values()];
}
