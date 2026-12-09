// Statistics for the Card library's Overview: card count, Card color, Pip count, Mana curve, card type, rarity and
// per-set rows, worked out from the card summaries /api/cards returns (see GLOSSARY.md for the terms); and the
// library's mana cost sort order. No DOM here.

export const COLORS = ['W', 'U', 'B', 'R', 'G'];
const CURVE = ['0', '1', '2', '3', '4', '5', '6', '7+'];
export const TYPES = ['Creature', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land', 'Planeswalker', 'Battle'];

export const RARITIES = ['C', 'U', 'R', 'M', 'S'];
/** A Token: a card made from a token frame (token, token-full, token-borderless). */
export const isToken = (template) => typeof template === 'string' && template.startsWith('token');
/** A card's rarity as the collector line prints it: empty is Common. */
const rarityOf = (c) => (RARITIES.includes(c.footer?.rarity) ? c.footer.rarity : 'C');

/** A card's Set code as the library groups it: trimmed, upper case; '' for a card without one. */
export const setCode = (c) => (c.footer?.set || '').trim().toUpperCase();

const zero = (keys) => Object.fromEntries(keys.map((k) => [k, 0]));

/** A mana cost string's symbols as written: trimmed, upper case, without braces. */
const symbols = (mana) => [...String(mana ?? '').matchAll(/\{([^}]*)\}/g)].map(([, raw]) => raw.trim().toUpperCase());

/** One mana symbol, read: what it adds to the Mana value, its colored pips, and its rank in the mana cost order
 * (compared element by element): X/Y/Z, generic number (smaller first), C, W U B R G, hybrid and Phyrexian (by their
 * colors, Phyrexian after its twin), S, unknown. */
function readSymbol(sym) {
  const parts = sym.split('/');
  if (['X', 'Y', 'Z'].includes(sym)) return { value: 0, pips: [], rank: [0] };
  if (/^\d+$/.test(sym)) return { value: Number(sym), pips: [], rank: [1, Number(sym)] };
  if (sym === 'C') return { value: 1, pips: [], rank: [2] }; // colorless mana: not a color
  if (COLORS.includes(sym)) return { value: 1, pips: [sym], rank: [3 + COLORS.indexOf(sym)] };
  if (parts.length === 2 && parts[0] === '2' && COLORS.includes(parts[1])) return { value: 2, pips: [parts[1]], rank: [8, COLORS.indexOf(parts[1])] }; // {2/W}: a white hybrid
  if (parts.length >= 2 && parts.every((p) => COLORS.includes(p) || p === 'P')) { // hybrid {W/U}, Phyrexian {W/P}, {W/U/P}
    const pips = parts.filter((p) => p !== 'P'), colors = pips.map((p) => COLORS.indexOf(p));
    return { value: 1, pips, rank: [8, colors[0] ?? -1, colors[1] ?? -1, parts.includes('P') ? 1 : 0] };
  }
  if (sym === 'S') return { value: 1, pips: [], rank: [9] }; // snow: not a color
  return { value: 0, pips: [], rank: [10] }; // unknown symbols add nothing
}

/** A mana cost string's symbols, read: its Mana value and the colored pips (a hybrid symbol has two colors). */
export function readMana(mana = '') {
  let value = 0;
  const pips = [];
  for (const sym of symbols(mana)) { const r = readSymbol(sym); value += r.value; pips.push(...r.pips); }
  return { value, pips };
}

/** The Card library's order of two mana cost strings (ascending), for sorting: no mana cost first, then a printed {0},
 * then lower Mana value; at the same Mana value the symbols are compared one by one as written (see readSymbol), the
 * shorter cost first when one runs out. 0 for costs that sort the same. */
export function compareManaCosts(a = '', b = '') {
  const sa = symbols(a), sb = symbols(b);
  const costKind = (s) => (!s.length ? 0 : s.length === 1 && s[0] === '0' ? 1 : 2); // no cost, {0}, any other cost
  const ra = sa.map(readSymbol), rb = sb.map(readSymbol);
  const manaValue = (r) => r.reduce((n, x) => n + x.value, 0);
  const first = costKind(sa) - costKind(sb) || manaValue(ra) - manaValue(rb);
  if (first) return first;
  for (let i = 0; i < Math.min(ra.length, rb.length); i++) {
    const x = ra[i].rank, y = rb[i].rank;
    for (let j = 0; j < Math.max(x.length, y.length); j++) {
      const d = (x[j] ?? -1) - (y[j] ?? -1);
      if (d) return d;
    }
  }
  return ra.length - rb.length; // the shorter cost first
}

/** The card types (of the eight) in a type line: the words before the em dash (or " - "); supertypes are ignored. */
export function cardTypes(type = '') {
  const words = String(type).split(/\s+[—–]\s*|\s+-\s+|—/)[0].toLowerCase().split(/\s+/);
  return TYPES.filter((t) => words.includes(t.toLowerCase()));
}

/** The Overview of a list of card summaries. */
export function cardStats(cards) {
  const s = { count: 0, tokens: 0, colors: zero([...COLORS, 'Multicolor', 'Colorless']), pips: zero(COLORS), curve: zero(CURVE), types: zero([...TYPES, 'No type']), rarities: zero(RARITIES) };
  const sets = new Map();
  for (const c of cards) {
    if (isToken(c.template)) { s.tokens++; continue; }
    s.count++;
    s.rarities[rarityOf(c)]++;
    const code = setCode(c);
    if (!sets.has(code)) sets.set(code, { set: code, count: 0, rarities: zero(RARITIES) });
    const row = sets.get(code);
    row.count++; row.rarities[rarityOf(c)]++;
    const { value, pips } = readMana(c.mana);
    for (const p of pips) s.pips[p]++;
    const colors = new Set(pips);
    s.colors[colors.size > 1 ? 'Multicolor' : colors.size ? [...colors][0] : 'Colorless']++;
    const types = cardTypes(c.type);
    for (const t of types.length ? types : ['No type']) s.types[t]++;
    if (!(types.includes('Land') && !String(c.mana || '').trim())) s.curve[value >= 7 ? '7+' : String(value)]++; // lands with no cost are off the curve
  }
  // set codes in order (numbers in them compared as numbers), cards without one last
  s.sets = [...sets.values()].sort((a, b) => !a.set - !b.set || a.set.localeCompare(b.set, undefined, { numeric: true }));
  return s;
}

/** A Set's shown symbol (Overview, Set dropdown), as a Symbol design id: its Set default symbol (setDefaults, by Set
 * code), else the design chosen by the most non-Token cards of the Set (a tie gives none), else null: show the Default
 * symbol. Designs that no longer exist (`exists(id)` false) are skipped. Display only: cards render by their own rules. */
export function shownSetSymbol(cards, code, { setDefaults = {}, exists = () => true } = {}) {
  const own = setDefaults[code];
  if (own && exists(own)) return own;
  const uses = new Map();
  for (const c of cards) if (setCode(c) === code && c.setSymbolPreset && !isToken(c.template) && exists(c.setSymbolPreset)) uses.set(c.setSymbolPreset, (uses.get(c.setSymbolPreset) || 0) + 1);
  let best = null, most = 0;
  for (const [id, n] of uses) if (n > most) { best = id; most = n; } else if (n === most) best = null; // a tie: none
  return best;
}
