// Statistics for the Card library's Overview: card count, Card color, Pip count, Mana curve, card type, rarity and
// per-set rows, worked out from the card summaries /api/cards returns (see GLOSSARY.md for the terms). No DOM here.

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

/** A mana cost string's symbols, read: its Mana value and the colored pips (a hybrid symbol has two colors). */
export function readMana(mana = '') {
  let value = 0;
  const pips = [];
  for (const [, raw] of String(mana).matchAll(/\{([^}]*)\}/g)) {
    const sym = raw.trim().toUpperCase();
    const parts = sym.split('/');
    if (/^\d+$/.test(sym)) value += Number(sym);
    else if (COLORS.includes(sym)) { value += 1; pips.push(sym); }
    else if (sym === 'C' || sym === 'S') value += 1; // colorless mana, snow: not colors
    else if (parts.length === 2 && parts[0] === '2' && COLORS.includes(parts[1])) { value += 2; pips.push(parts[1]); } // {2/W}
    else if (parts.length >= 2 && parts.every((p) => COLORS.includes(p) || p === 'P')) { // hybrid {W/U}, Phyrexian {W/P}, {W/U/P}
      value += 1; pips.push(...parts.filter((p) => p !== 'P'));
    } // X, Y, Z and unknown symbols add nothing
  }
  return { value, pips };
}

/** The Card library's order of two mana cost strings (ascending), for sorting: no mana cost first, then lower Mana value;
 * at the same Mana value a printed {0} first, then the symbols compared one by one as written (see symbolRank), the
 * shorter cost first when one runs out. 0 for costs that sort the same. */
export function compareManaCosts(a = '', b = '') {
  const sa = symbols(a), sb = symbols(b);
  const head = (s) => (!s.length ? 0 : s.length === 1 && s[0] === '0' ? 1 : 2); // no cost, {0}, any other cost
  const value = head(sa) - head(sb) || readMana(a).value - readMana(b).value;
  if (value) return value;
  const x = sa.map(symbolRank), y = sb.map(symbolRank);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    for (let j = 0; j < Math.max(x[i].length, y[i].length); j++) {
      const d = (x[i][j] ?? -1) - (y[i][j] ?? -1);
      if (d) return d;
    }
  }
  return x.length - y.length; // the shorter cost first
}

/** A mana cost string's symbols as written: trimmed, upper case, without braces. */
const symbols = (mana) => [...String(mana).matchAll(/\{([^}]*)\}/g)].map(([, raw]) => raw.trim().toUpperCase());

/** A symbol's place in the mana cost order, compared element by element: X/Y/Z, generic number (smaller first), C, W U B R G, hybrid and
 * Phyrexian (by their colors), S, unknown. */
function symbolRank(sym) {
  if (['X', 'Y', 'Z'].includes(sym)) return [0];
  if (/^\d+$/.test(sym)) return [1, Number(sym)];
  if (sym === 'C') return [2];
  if (COLORS.includes(sym)) return [3 + COLORS.indexOf(sym)];
  const parts = sym.split('/');
  if (parts.length === 2 && parts[0] === '2' && COLORS.includes(parts[1])) return [8, COLORS.indexOf(parts[1])]; // {2/W}: a white hybrid
  if (parts.length >= 2 && parts.every((p) => COLORS.includes(p) || p === 'P')) { // hybrid {W/U}, Phyrexian {W/P}, {W/U/P}
    const colors = parts.filter((p) => p !== 'P').map((p) => COLORS.indexOf(p));
    return [8, colors[0] ?? -1, colors[1] ?? -1, parts.includes('P') ? 1 : 0];
  }
  if (sym === 'S') return [9];
  return [10];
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
