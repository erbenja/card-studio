// The real-card layout rules: what decides where things go on a card, shared by every renderer. Pure functions and
// data, no Node or browser APIs: the Card Conjurer renderer also loads this file into its page.
//
// Sizes and positions are card fractions (of CARD_SIZE) unless a name says px. Frames are listed in drawing order:
// the first is drawn first (bottom), the last on top. A frame is {name, src, masks: [{name, src}], bounds?, erase?};
// src paths are those of Card Conjurer's image folder, which every renderer draws from (or from a pack built from it).
import { TEMPLATES, TOKEN_FRAMES, CARD_SIZE } from './templates.js';

const [CARD_W, CARD_H] = CARD_SIZE;
/** Card fraction → px, rounded as Card Conjurer rounds (its scaleWidth / scaleHeight). */
export const scaleWidth = (f) => Math.round(f * CARD_W);
export const scaleHeight = (f) => Math.round(f * CARD_H);

// ---------- rules text ----------

// Rules text set like printed M15 cards. Tuned against Scryfall scans of real cards rendered with the same text:
// identical line breaks, each line's width within ~10 px, line pitch within 1%, first/last line within ~6 px.
// Card Conjurer's defaults start the text ~20 px too high and set it slightly smaller with looser leading
// (text 2.5% narrower), and its paragraph and flavor-divider gaps are a few px too tall.
//   top/bottom: inset of the text area inside the template's rules box
//   size: maximum text size (shrunk to fit); lineSpacing: leading (fraction of the text size)
//   stamp: lowest the text area may reach on rare/mythic cards (holo stamp tab below the box)
//   paraUp / flavorUp: px removed from each paragraph gap / from each side of the flavor divider bar
export const RULES_INSET = { top: 0.009, bottom: 0.008, size: 0.0364, stamp: 0.9055, lineSpacing: -0.024, paraUp: 6, flavorUp: 7 };

const FLAVOR = /\{(?:old)?flavor\}/;

// Real cards set reminder text "(…)" and ability words ("Landfall — …") in italics. Same rule as Card Conjurer's
// own Scryfall import; only the rules part (not flavor), and left alone when the text already has {i} tags.
const ITALIC_EXEMPT = new Set(['Boast', 'Cycling', 'Visit', 'Prize', 'I', 'II', 'III', 'IV', 'I, II', 'II, III', 'III, IV', 'I, II, III',
  'II, III, IV', 'I, II, III, IV', '• Khans', '• Dragons', '• Mirran', '• Phyrexian', 'Prototype', 'Companion', 'To solve', 'Solved']);

/** Rules text as on real cards: italics for reminder text and ability words, paragraph and flavor spacing. */
export function realCardRules(rules) {
  rules = rules.replace(/\{q\}/gi, '{untap}'); // Oracle text writes the untap symbol {Q}; the text engine calls it {untap}
  const cut = rules.search(FLAVOR);
  let oracle = cut < 0 ? rules : rules.slice(0, cut), rest = cut < 0 ? '' : rules.slice(cut);
  if (!/\{\/?i\}/.test(oracle)) oracle = oracle.replace(/\((?:.*?)\)|^(?:• )?[A-Z][^"\n(){}—.,:]{0,30}(?= — )/gm, (a) => (ITALIC_EXEMPT.has(a.trim()) ? a : `{i}${a}{/i}`));
  // {flavor} leaves a full empty line for the divider bar (2 line heights from rules to flavor); real cards use
  // ~1.86. Move the bar and the flavor up a little (px at full text size; shrunk text is close enough).
  if (oracle.trim() && /^\{flavor\}/.test(rest)) rest = rest.replace(/^\{flavor\}/, `{/indent}{lns}{up${RULES_INSET.flavorUp}}{bar}{lns}{up${RULES_INSET.flavorUp}}{fixtextalign}{i}`);
  if (RULES_INSET.paraUp) oracle = oracle.replace(/\n/g, `\n{up${RULES_INSET.paraUp}}`);
  return oracle + rest;
}

/**
 * The rules text area, inset from the template's rules box {y, height} to match real cards; on rare/mythic
 * (stamped) it also ends above the holo stamp tab. → {y, height, size, lineSpacing}; the text is shrunk to fit.
 * d20 tables ({roll…} rows) keep the default leading: their shaded band closes at the first line end with extra
 * line spacing, so with the tuned leading only a row's first line would be shaded.
 */
export function rulesBox(box, { stamped = false, rulesScale = 1, rules = '' } = {}) {
  const y = box.y + RULES_INSET.top;
  const bottom = box.y + box.height - RULES_INSET.bottom;
  return {
    y, height: (stamped ? Math.min(bottom, RULES_INSET.stamp) : bottom) - y,
    size: RULES_INSET.size * (rulesScale || 1),
    lineSpacing: /\{roll/.test(rules) ? 0 : RULES_INSET.lineSpacing,
  };
}

// ---------- Text tags ----------

/** Text tags no renderer draws: {elemid…} reads a field of Card Conjurer's own editor page, not the card. */
const DROPPED_TAG = /\{elemid[^}]*\}/gi;

/** The card's text without the Text tags that can't be drawn. → {card, dropped: the tags removed, as written} */
export function dropUndrawableTags(c) {
  const dropped = [];
  const clean = (s) => (typeof s === 'string' ? s.replace(DROPPED_TAG, (t) => { dropped.push(t); return ''; }) : s);
  const out = { ...c };
  for (const k of ['name', 'mana', 'type', 'rules', 'pt', 'artist']) if (k in out) out[k] = clean(out[k]);
  if (c.footer) out.footer = Object.fromEntries(Object.entries(c.footer).map(([k, v]) => [k, clean(v)]));
  return { card: out, dropped };
}

// ---------- the card as a renderer draws it ----------

/**
 * A card ready to draw, the same for every renderer: the undrawable Text tags dropped, the footer's rarity in upper
 * case, rules text as on real cards. → {card (as drawn), pick (what frames are picked from: its own rules text),
 * footer (or null), dropped (the Text tags removed)}.
 */
export function cardToDraw(card) {
  const { card: cleaned, dropped } = dropUndrawableTags(card);
  const footer = cleaned.footer ? { ...cleaned.footer, rarity: (cleaned.footer.rarity || '').toUpperCase() } : null;
  const pick = { mana: cleaned.mana, type: cleaned.type, rules: cleaned.rules || '', pt: cleaned.pt, tokenColor: cleaned.tokenColor };
  return { card: { ...cleaned, rules: realCardRules(cleaned.rules || '') }, pick, footer, dropped };
}

// ---------- name and mana cost ----------

/** Room between the end of the name and the first mana symbol (about a third of a symbol). */
export const TITLE_GAP = 0.012;

/**
 * Width of a mana cost in px, as the text engine lays it out: each symbol is width × size × 0.78 plus spacing
 * (size × 0.04 + manaSpacing) on both sides. symbolWidth(code) → the symbol's width ratio, or undefined if unknown;
 * codes are tried as written ("wu") and reversed ("uw"), without slashes.
 */
export function manaCostWidth(mana, { size, manaSpacing = 0 }, symbolWidth) {
  const sizePx = scaleHeight(size), gap = sizePx * 0.04 + scaleWidth(manaSpacing || 0);
  let px = 0;
  for (const m of (mana || '').match(/\{[^}]+\}/g) || []) {
    const code = m.slice(1, -1).toLowerCase().replaceAll('/', '');
    const w = symbolWidth(code) ?? symbolWidth(code.split('').reverse().join(''));
    if (w !== undefined) px += w * sizePx * 0.78 + 2 * gap;
  }
  return px;
}

/**
 * Printed cards never move or shrink the mana cost: the name gets the room left of it, minus a gap, and is shrunk
 * to fit on one line. title: {x, width (the whole title bar)}; mana: the right-aligned cost box {x, width}.
 * → the name box width.
 */
export function nameWidth(title, mana, manaPx) {
  if (!manaPx) return title.width;
  const manaLeft = (mana.x || 0) + mana.width - manaPx / CARD_W;
  return Math.max(0.15, Math.min(title.width, manaLeft - TITLE_GAP - title.x));
}

/** How much the name is shrunk to fit: 1 = full size. roomPx: its box width; textPx: its width at full size. */
export const nameFit = (roomPx, textPx) => (textPx ? Math.min(1, roomPx / textPx) : 1);

// ---------- type line and set symbol ----------

/** Room between the end of the type line and the set symbol. */
export const TYPE_SYMBOL_GAP = 0.012;

/** The type line box width: clear of the set symbol (left edge setSymbolX) when the card has one (a footer). */
export const typeWidth = (type, { setSymbolX, footer }) => (footer ? Math.min(type.width, setSymbolX - type.x - TYPE_SYMBOL_GAP) : type.width);

// ---------- P/T box ----------

/**
 * The P/T box covers the rules box's bottom-right corner. As on printed cards, text that ends before the box keeps
 * the whole rules box; text that runs into this zone (card px, from {x0, y0} to the rules box's bottom-right
 * corner) makes the rules box end above the P/T box (ptAvoidedHeight), and the text is shrunk to fit.
 */
export const ptZone = (template) => { const b = TEMPLATES[template].ptBox; return { x0: Math.round((b.x + 0.008) * CARD_W), y0: Math.round((b.y + 0.006) * CARD_H) }; };
export const ptAvoidedHeight = (template, rulesY) => Math.max(0.05, TEMPLATES[template].ptBox.y + 0.004 - rulesY);
/**
 * Whether the rules text runs into the P/T zone, worked out from where its lines' ink is (no test draw): ink is a list
 * of boxes {x0, y0, x1, y1} in card px (each word, symbol and flavor bar as measured), rules the rules box {x, y, width,
 * height}. Ink counts from the coverage that makes a pixel visibly drawn (alpha over 40 of 255), as the test draw
 * did: a box must reach that far past the zone's edge.
 */
export function runsIntoPt(ink, template, rules) {
  const { x0, y0 } = ptZone(template);
  const x1 = Math.round((rules.x + rules.width) * CARD_W), y1 = Math.round((rules.y + rules.height) * CARD_H);
  const reach = 40 / 255;
  return x1 > x0 && y1 > y0 && ink.some((b) => b.x1 > x0 + reach && b.y1 > y0 + reach && b.x0 < x1 - reach && b.y0 < y1 - reach);
}
/** Whether the P/T rule applies: a card with P/T and rules text, on a template with a P/T box and a rules box. */
export const ptMatters = (c, template, hasRulesBox) => !!(c.pt && TEMPLATES[template].ptBox && c.rules && hasRulesBox);

// ---------- full-art token rules box ----------

/**
 * Full-art tokens: the template size whose rules box the text fits, smallest first (or the one chosen in
 * tokenText). The text is estimated from its width at the rules text size: lines per paragraph plus a little for
 * each paragraph gap, against what each box holds. measure(text, sizePx) → width in px in the rules font.
 */
export function tokenTextSize(template, { tokenText = '', rules = '', rulesScale = 1 }, measure) {
  const sizes = TEMPLATES[template].sizes;
  const chosen = sizes.find((x) => x.key === tokenText);
  if (chosen) return chosen;
  const size = scaleHeight(RULES_INSET.size * (rulesScale || 1)), width = 0.828 * CARD_W - 20;
  const paras = (rules || '').replace(/\{(?:old)?flavor\}/g, '\n').replace(/\{[^}]*\}/g, (x) => (/^\{[0-9wubrgcxtsqp/]+\}$/i.test(x) ? 'MM' : '')).split('\n').filter((p) => p.trim());
  if (!paras.length) return sizes[0];
  const lines = paras.reduce((n, p) => n + Math.max(1, Math.ceil(measure(p, size) / width)), 0) + Math.max(0, paras.length - 1) * 0.35;
  return sizes.find((x) => x.rulesHeight && lines * size * 1.02 <= x.rulesHeight * CARD_H - 0.02 * CARD_H) || sizes.at(-1);
}

// ---------- frames ----------

/** Rules text frames are picked from: without the flavor text (a "Mountain" in a land's flavor adds no red). */
export const frameRules = (rules) => (rules || '').split(FLAVOR)[0];
/**
 * The mana cost frames are picked from. Any "/" makes a cost hybrid (neutral bars, split frame), but Phyrexian mana
 * is written with one too: {G}{W/P} is an ordinary green-white gold card on printed cards. So Phyrexian marks are
 * removed ({W/P} → {W}, hybrid Phyrexian {G/W/P} → {G/W}, still hybrid); the card keeps its real cost.
 */
export const framePickCost = (mana) => (mana || '').replace(/\{([^}]*)\}/g, (sym, inner) => `{${inner.split('/').filter((p) => p.toUpperCase() !== 'P').join('/')}}`);
/** The type line frames are picked from: without "snow" (also inside a word like "Snowman"); no snow frames exist. */
export const framePickType = (type) => (type || '').replace(/snow/gi, '');

/** The frame colors from the mana cost, or for lands from the mana they add and their basic land types. */
function frameColors(mana, type, rules) {
  if (!type.toLowerCase().includes('land')) return [...new Set(mana.toUpperCase().split('').filter((ch) => 'WUBRG'.includes(ch)))];
  let colors = [];
  for (const line of rules.split('\n')) {
    let at = line.indexOf('Add'), length = 3;
    if (at === -1) { at = line.toLowerCase().indexOf(' add'); length = 4; }
    if (at !== -1) {
      const after = line.substring(at + length).toLowerCase();
      for (const c of 'WUBRG') if (after.includes(`{${c.toLowerCase()}}`)) colors.push(c);
    }
  }
  const lower = rules.toLowerCase(), typeLower = type.toLowerCase();
  for (const [c, land] of [['W', 'plains'], ['U', 'island'], ['B', 'swamp'], ['R', 'mountain'], ['G', 'forest']]) {
    if (!colors.includes(c) && (lower.includes(land) || typeLower.includes(land))) colors.push(c);
  }
  if (lower.includes('search') && colors.length === 0) {
    const fetches = rules.includes('into your hand') || (rules.includes('tapped') && !lower.includes('enters the battlefield tapped') && !lower.includes('untap'));
    colors = fetches ? [] : ['W', 'U', 'B', 'R', 'G'];
  }
  if (['any color', 'any one color', 'choose a color', 'any combination of colors'].some((s) => rules.includes(s))) colors = ['W', 'U', 'B', 'R', 'G'];
  return colors;
}

/** Which color letter each part of the frame takes (W U B R G, M gold, A artifact, L land, C colorless, V vehicle, WL…). */
function frameLetters(colors, mana, type, pt, style) {
  colors = colors.map((c) => c.toUpperCase());
  const PAIRS = ['UW', 'BW', 'RB', 'GB', 'BU', 'RU', 'GR', 'WR', 'WG', 'UG']; // listed in the order printed cards use
  if (PAIRS.includes(colors.join(''))) colors.reverse();
  const hybrid = mana.includes('/'), land = type.includes('Land'), borderless = style === 'Borderless';
  let rules;
  if (land) rules = colors.length === 0 ? 'L' : colors.length > 2 ? 'ML' : colors[0] + 'L';
  else if (colors.length > 2) rules = 'M';
  else if (colors.length) rules = colors[0];
  else rules = borderless && !type.includes('Artifact') ? 'C' : 'A';
  const rulesRight = colors.length === 2 ? (land ? colors[1] + 'L' : colors[1]) : undefined;
  let typeTitle;
  if (colors.length >= 2) typeTitle = hybrid || land ? (colors.length >= 3 ? 'M' : 'L') : 'M';
  else if (land) typeTitle = colors.length === 0 ? 'L' : colors[0] + 'L';
  else if (colors.length === 1) typeTitle = colors[0];
  else typeTitle = borderless && !type.includes('Artifact') ? 'C' : 'A';
  const ptLetter = pt ? (type.includes('Vehicle') ? 'V' : typeTitle === 'L' ? 'C' : typeTitle) : undefined;
  let frame;
  if (land) frame = 'L';
  else if (type.includes('Vehicle')) frame = 'V';
  else if (type.includes('Artifact')) frame = 'A';
  else if (colors.length > 2) frame = 'M';
  else if (colors.length === 2) frame = hybrid ? colors[0] : 'M';
  else frame = colors.length === 1 ? colors[0] : 'L';
  const frameRight = !(type.includes('Vehicle') || type.includes('Artifact')) && colors.length === 2 && hybrid ? colors[1] : undefined;
  return { pinline: rules, pinlineRight: rulesRight, rules, rulesRight, typeTitle, pt: ptLetter, frame, frameRight };
}

const FRAME_NAMES = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', M: 'Multicolored', A: 'Artifact', L: 'Land', C: 'Colorless', V: 'Vehicle',
  WL: 'White Land', UL: 'Blue Land', BL: 'Black Land', RL: 'Red Land', GL: 'Green Land', ML: 'Multicolored Land' };
const RIGHT_HALF = { src: '/img/frames/maskRightHalf.png', name: 'Right Half' };
const halfMask = (right) => (right ? [{ ...RIGHT_HALF }] : []);
const innerCrown = (name, src, right) => ({ name, src, masks: halfMask(right), bounds: { height: 0.0239, width: 0.672, x: 0.164, y: 0.0239 } });
const isLandPair = (l) => l.includes('L') && l.length > 1;

/** An M15 frame part (Card Conjurer's makeM15FrameByLetter). */
function m15Frame(letter, mask, right = false, style = 'regular') {
  letter = letter.toUpperCase();
  if ((mask.includes('Crown') || mask === 'PT' || mask.includes('Stamp')) && isLandPair(letter)) letter = letter[0];
  const name = FRAME_NAMES[letter];
  if (mask === 'Crown Border Cover') return { name: 'Legend Crown Border Cover', src: '/img/black.png', masks: [], bounds: { height: 0.0177, width: 0.9214, x: 0.0394, y: 0.0277 } };
  if (mask === 'Crown') return { name: `${name} Legend Crown`, src: `/img/frames/m15/crowns/m15Crown${letter}.png`, masks: halfMask(right), bounds: { height: 0.1667, width: 0.9454, x: 0.0274, y: 0.0191 } };
  if (mask === 'Inner Crown') return innerCrown(`${name} ${mask} (${style})`, `/img/frames/m15/innerCrowns/m15InnerCrown${letter}${style}.png`, right);
  if (mask === 'PT') return { name: `${name} Power/Toughness`, src: `/img/frames/m15/regular/m15PT${letter}.png`, masks: [], bounds: { height: 0.0733, width: 0.188, x: 0.7573, y: 0.8848 } };
  let src = `/img/frames/m15/${style.toLowerCase()}/m15Frame${letter}.png`;
  if (isLandPair(letter)) src = src.replace(`m15Frame${letter}`, 'l' + letter[0].toLowerCase());
  if (style === 'Nyx') src = src.replace('.png', 'Nyx.png');
  return { name: `${name} Frame`, src, masks: [{ src: `/img/frames/m15/regular/m15Mask${mask}.png`, name: mask }, ...halfMask(right)] };
}

/** A borderless frame part (Card Conjurer's makeBorderlessFrameByLetter). */
function borderlessFrame(letter, mask, right = false, style) {
  letter = letter.toUpperCase();
  if (letter === 'V') letter = 'A';
  if (letter === 'ML') letter = 'M';
  else if (isLandPair(letter)) letter = letter[0];
  const name = FRAME_NAMES[letter];
  if (mask === 'Legend Crown Outline') return { name: 'Legend Crown Outline', src: '/img/frames/m15/crowns/m15CrownFloatingOutline.png', masks: [], bounds: { height: 0.1062, width: 0.944, x: 0.028, y: 0.0172 } };
  if (mask === 'Crown Border Cover') return { name: 'Legend Crown Border Cover', erase: true, src: '/img/black.png', masks: [], bounds: { height: 0.0177, width: 0.9214, x: 0.0394, y: 0.0277 } };
  if (mask === 'Crown') return { name: `${name} Legend Crown`, src: `/img/frames/m15/crowns/m15Crown${letter}Floating.png`, masks: halfMask(right), bounds: { height: 0.1024, width: 0.9387, x: 0.0307, y: 0.0191 } };
  // Card Conjurer passes no style for the right half's inner crown, so that image ("…undefined.png") doesn't exist
  if (mask === 'Inner Crown') return innerCrown(`${name} ${mask} (${style})`, `/img/frames/m15/innerCrowns/m15InnerCrown${letter}${style}.png`, right);
  if (mask === 'PT') return { name: `${name} Power/Toughness`, src: `/img/frames/m15/borderless/pt/${letter.toLowerCase()}.png`, masks: [], bounds: { height: 0.066666666666, width: 0.182666666666, x: 0.764, y: 0.8861904761904762 } };
  const maskSrc = mask === 'Pinline' ? `/img/frames/m15/genericShowcase/m15GenericShowcaseMask${mask}.png` : `/img/frames/m15/regular/m15Mask${mask}.png`;
  return { name: `${name} Frame`, src: `/img/frames/m15/borderless/m15GenericShowcaseFrame${letter}.png`, masks: [{ src: maskSrc, name: mask }, ...halfMask(right)] };
}

/** Nyx frames that exist; the others (e.g. the neutral bars of a hybrid card) use the same frame without the stars. */
const NYX_FRAMES = new Set(['W', 'U', 'B', 'R', 'G', 'M', 'A'].map((l) => `m15Frame${l}Nyx.png`));
const nyxFallback = (f) => {
  const m = /\/m15\/nyx\/(.*Nyx\.png)$/.exec(f.src);
  return m && !NYX_FRAMES.has(m[1].split('/').pop()) ? { ...f, src: f.src.replace('/m15/nyx/', '/m15/regular/').replace(/Nyx\.png$/, '.png') } : f;
};

/** Frames of a regular or borderless card, top first (the order the parts are listed in, as Card Conjurer keeps them). */
function autoFrames(letters, type, borderless) {
  const lower = type.toLowerCase();
  const style = lower.includes('enchantment creature') || lower.includes('enchantment artifact') ? 'Nyx' : 'regular'; // snow is never set: see framePickType
  const p = letters, out = [];
  const part = borderless ? (l, mask, right) => borderlessFrame(l, mask, right) : (l, mask, right) => m15Frame(l, mask, right, style);
  if (type.includes('Legendary')) {
    if (style === 'Nyx') {
      if (p.pinlineRight) out.push(borderless ? borderlessFrame(p.pinlineRight, 'Inner Crown', true) : m15Frame(p.pinlineRight, 'Inner Crown', true, style));
      out.push(m15Frame(p.pinline, 'Inner Crown', false, style));
    }
    if (p.pinlineRight) out.push(part(p.pinlineRight, 'Crown', true));
    out.push(part(p.pinline, 'Crown', false));
    if (borderless) out.push(borderlessFrame(p.pinline, 'Legend Crown Outline'));
    out.push(part(p.pinline, 'Crown Border Cover', false));
  }
  if (p.pt) out.push(part(p.pt, 'PT', false));
  if (p.pinlineRight) out.push(part(p.pinlineRight, 'Pinline', true));
  out.push(part(p.pinline, 'Pinline', false));
  out.push(part(p.typeTitle, 'Type', false));
  out.push(part(p.typeTitle, 'Title', false));
  if (!borderless) {
    if (p.pinlineRight) out.push(part(p.rulesRight, 'Rules', true));
    out.push(part(p.rules, 'Rules', false));
    if (p.frameRight) out.push(part(p.frameRight, 'Frame', true));
    out.push(part(p.frame, 'Frame', false));
  } else out.push(part(p.rules, 'Rules', false));
  out.push(part(p.frame, 'Border', false));
  return out;
}

/** Token frame images by frame pack: the token frame of a color letter (W U B R G M A L). */
const TOKEN_FRAME_SRC = {
  TokenRegularM15: (l) => `/img/frames/token/m15/regular/${l.toLowerCase()}.png`,
  'TokenRegular-1': (l) => `/img/frames/token/regular/tokenFrame${l}Regular.png`,
  'TokenShort-1': (l) => `/img/frames/token/short/tokenFrame${l}Short.png`,
  'TokenTall-1': (l) => `/img/frames/token/tall/tokenFrame${l}Tall.png`,
  'TokenTextless-1': (l) => `/img/frames/token/textless/tokenFrame${l}Textless.png`,
  TokenTextlessBorderless: (l) => `/img/frames/token/textless-borderless/tokenFrame${l}Textless.png`,
};
/** The token color a card uses: its own, or artifact. */
export const tokenColorOf = (c) => (TOKEN_FRAMES[c.tokenColor] ? c.tokenColor : 'A');

/**
 * The frames a card is drawn with, in drawing order. Regular and borderless cards: from the mana cost, type line and
 * rules text (without flavor, Phyrexian marks and "snow"; see framePick*), as Card Conjurer's autoFrame picks them:
 * mono, gold, two-color split, hybrid, artifact, colorless, land colored by the mana it adds, legendary crown, Nyx for
 * enchantment creatures. Tokens: the token frame of the card's token color, under its P/T box.
 * pack: the template's frame pack (a full-art token's size has its own, see tokenTextSize).
 */
export function pickFrames(c, template, pack = TEMPLATES[template].pack) {
  const tpl = TEMPLATES[template];
  if (tpl.token) {
    const names = TOKEN_FRAMES[tokenColorOf(c)];
    const frame = { name: `${names.frame} Frame`, src: TOKEN_FRAME_SRC[pack](tokenColorOf(c)), masks: [] };
    const pt = c.pt && { name: `${names.pt} Power/Toughness`, src: `/img/frames/m15/regular/m15PT${LETTER[names.pt]}.png`, masks: [], bounds: { x: 0.7573, y: 0.8848, width: 0.188, height: 0.0733 } };
    return [frame, pt].filter(Boolean);
  }
  const type = framePickType(c.type), mana = framePickCost(c.mana), borderless = pack === 'Borderless';
  const letters = frameLetters(frameColors(mana, type, frameRules(c.rules)), mana, type, c.pt || '', borderless ? 'Borderless' : undefined);
  return autoFrames(letters, type, borderless).map(nyxFallback).reverse();
}

/** The P/T text: white on M15 vehicles (their P/T box is dark). */
export const ptText = (c, template) => {
  const pt = c.pt || '';
  return TEMPLATES[template].pack === 'M15Regular-1' && framePickType(c.type).includes('Vehicle') && !pt.includes('fff') ? `{fontcolor#fff}${pt}` : pt;
};

// ---------- holo stamp ----------

/** Rare and mythic cards get the holo stamp under the text box, unless it is turned off. */
export const isStamped = (c, footer) => !!footer && /^[RM]$/.test((footer.rarity || '').toUpperCase()) && c.holoStamp !== 'none';

const LETTER = { White: 'W', Blue: 'U', Black: 'B', Red: 'R', Green: 'G', Multicolored: 'M', Artifact: 'A', Land: 'L', Colorless: 'C' };
const STAMP_TAB = { x: 0.436, y: 0.9034, width: 0.128, height: 0.0458 };
const STAMP_OVAL = { x: 0.4554, y: 0.9172, width: 0.0894, height: 0.0320 };

/**
 * The frames with the holo stamp added: a frame-colored tab under the text box and the foil oval on it, blank
 * (outline only) or with a holo pattern (c.holoStamp === 'design'). The tab is part of the pinline: one color, or on
 * two-color cards (gold or hybrid, whose pinline is split) the left color with the right color over its right half.
 * Token tabs take the token color (land: colorless). The frames given are kept (the same objects).
 */
export function withHoloStamp(frames, c, template) {
  const token = !!TEMPLATES[template].token;
  const pinlines = frames.filter((f) => (f.masks || []).some((m) => m.name === 'Pinline'));
  const letterOf = (f) => LETTER[(f?.name || '').split(' ')[0]] || 'C';
  let tabs;
  if (token) { const l = tokenColorOf(c); tabs = [l === 'L' ? 'C' : l]; }
  else if (pinlines.length === 2) {
    const right = pinlines.find((f) => f.masks.some((m) => m.name === 'Right Half')) || pinlines[1];
    tabs = [letterOf(pinlines.find((f) => f !== right)), letterOf(right)];
  } else tabs = [pinlines.length > 2 ? 'M' : letterOf(pinlines[0])];
  if (tabs[1] === tabs[0]) tabs.pop();
  const stamps = [
    ...tabs.map((l, i) => ({ name: 'Holo Stamp Tab', src: `/img/frames/m15/holoStamps/m15HoloStamp${l}.png`, bounds: { ...STAMP_TAB }, masks: i ? [{ ...RIGHT_HALF }] : [] })),
    // the name stays "Gray Holo Stamp", which Card Conjurer looks for
    { name: 'Gray Holo Stamp', src: `/img/frames/m15/holoStamps/${c.holoStamp === 'design' ? 'stamp' : 'gray'}.png`, masks: [], bounds: { ...STAMP_OVAL } },
  ];
  // on top of the frames: the oval topmost on regular cards, the first tab topmost on tokens (as Card Conjurer stacks them)
  return token ? [...frames, ...stamps.reverse()] : [...frames, ...stamps];
}

// ---------- collector footer ----------

/**
 * The collector footer's text lines, below the text box: rarity and number (and a note) on the first line, set,
 * language and the artist (after the paintbrush) on the second, the year and copyright on the right. Card
 * Conjurer's own trademark and site lines are left out. footer: {rarity, number, set, language, artist, year, note,
 * copyright}; color: the template's footer text color. → {line1, line2, right}: text boxes in the text engine's terms.
 */
export function footerLines(footer, color = 'white') {
  const base = { x: 0.0647, width: 0.8707, oneLine: true, color, outlineWidth: 0.003 };
  const brush = `{savex}{fontbelerenbsc}{fontsize${scaleHeight(0.001)}}{upinline${scaleHeight(0.0005)}}￮{savex2}`;
  const rarity = (footer.rarity || '').toUpperCase();
  const line1 = [rarity, footer.number && `{kerning3}${footer.number}{kerning0}`].filter(Boolean).join(' ') + (footer.note ? `   ${footer.note}` : '');
  const line2 = [footer.set, footer.language].filter(Boolean).join(' • ') + (footer.artist ? `  ${brush}${footer.artist}` : '');
  const right = [footer.year && `© ${footer.year}`, footer.copyright].filter(Boolean).join(' ');
  return {
    line1: { ...base, text: line1, y: 0.9377, height: 0.0171, font: 'gothammedium', size: 0.0171 },
    line2: { ...base, text: line2, y: 0.9548, height: 0.0171, font: 'gothammedium', size: 0.0171 },
    right: { ...base, text: right && `{ptshift0,0.0172}${right}`, y: 0.9377, height: 0.0167, font: 'mplantin', size: 0.0162, align: 'right' },
  };
}
