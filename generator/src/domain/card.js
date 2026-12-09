// The Studio's card record and the rules applied to it. Pure functions: no files, no rendering.
//
// Card fields: name, mana, type, oracle, flavor, pt, template ('regular' | 'borderless'),
//   rulesScale: text size of the rules text box (1 = normal), tokenColor (token templates: W U B R G M A L, '' = auto), tokenText (full-art token box: none/short/regular/tall, '' = auto), art: artId, artName, artInfo, artMode ('fit' | 'match'), artScale (1 = fit / matched size), artOffsetX/Y (card px),
//   source (opened from a card image): sourceId, sourceTemplate, cropId,
//   collector line: footerOn, footer { rarity, number, set, language, artist, year, note, copyright },
//   holoStamp: the stamp on rare/mythic cards, 'blank' (default: the foil oval as an outline), 'design' (Card Conjurer's
//     holo pattern in the oval) or 'none' (no stamp tab or oval: the text box ends where it does on other rarities),
//   set symbol: setSymbolPreset (a ready-made design, 'set/design', in the card's rarity) or setSymbolId (an uploaded image).
import { TEMPLATES, TOKEN_FRAMES, TOKEN_TEXT } from './templates.js';
import { badRequest } from './errors.js';

/** The holo stamp choices of rare and mythic cards; anything else reads as 'blank'. */
export const HOLO_STAMPS = ['blank', 'design', 'none'];
export const holoStampOf = (v) => (HOLO_STAMPS.includes(v) ? v : 'blank');

export const FOOTER_FIELDS = ['rarity', 'number', 'set', 'language', 'artist', 'year', 'note', 'copyright'];
export const footerDefaults = () => ({ year: String(new Date().getFullYear()), language: 'EN', rarity: 'C' });

/** Card Conjurer rules text: oracle, then {flavor} and the flavor text. */
export function rulesText(card) {
  const oracle = (card.oracle || '').trim(), flavor = (card.flavor || '').trim();
  return oracle + (flavor ? `{flavor}${flavor}` : '');
}

/** Collector footer as rendered (defaults for empty fields), or null when switched off. */
export function renderFooter(card) {
  if (card.footerOn === false) return null;
  return { ...footerDefaults(), ...Object.fromEntries(Object.entries(card.footer || {}).filter(([, v]) => v !== '' && v != null)) };
}

/** Size of the rules text box's text (rules + flavor) as a factor of the normal size, 0.6–1.4 (1 when unset). The
 * renderer still shrinks text that doesn't fit the box. */
export const RULES_SCALE = { min: 0.6, max: 1.4 };
export const rulesScale = (card) => Math.min(RULES_SCALE.max, Math.max(RULES_SCALE.min, Number(card.rulesScale) || 1));

/**
 * Frame color of a token (W U B R G, M = multicolored, A = colorless/artifact, L = land): the card's tokenColor when
 * set, else from colored mana symbols in its cost, else from the type line (artifact → A, land → L), else A.
 * Tokens have no mana cost, so their color is usually set explicitly (Make token sets it from the creating text).
 */
export function tokenColor(card) {
  if (TOKEN_FRAMES[card.tokenColor]) return card.tokenColor;
  const colors = [...new Set(((card.mana || '').match(/\{[^}]+\}/g) || []).flatMap((m) => m.toUpperCase().match(/[WUBRG]/g) || []))];
  if (colors.length) return colors.length > 1 ? 'M' : colors[0];
  if (/\bland\b/i.test(card.type || '') && !/\bcreature\b/i.test(card.type || '')) return 'L';
  return 'A';
}

/** Text part of the renderer input (art and set symbol are resolved by the services). */
export function toRenderText(card) {
  const footer = renderFooter(card);
  return { name: card.name || '', mana: card.mana || '', type: card.type || '', rules: rulesText(card), rulesScale: rulesScale(card), pt: card.pt || '', artist: footer?.artist || '', footer,
    holoStamp: holoStampOf(card.holoStamp),
    ...(TEMPLATES[card.template]?.token ? { tokenColor: tokenColor(card), tokenText: TOKEN_TEXT.includes(card.tokenText) ? card.tokenText : '' } : {}) };
}

/** Opened from a card image, but the original art has not been found yet. */
export const needsArt = (card) => !!card.sourceId && (!card.artId || card.artId === card.cropId);

/** Library listing entry: what the Cards grid and table show (no art or source details). */
export const summary = (id, card, updated, renderVersion = null) => ({
  id, name: card.name, type: card.type, mana: card.mana, oracle: card.oracle || '', flavor: card.flavor || '', pt: card.pt || '',
  template: card.template || 'regular', holoStamp: holoStampOf(card.holoStamp), footerOn: card.footerOn !== false,
  footer: Object.fromEntries(FOOTER_FIELDS.map((k) => [k, card.footer?.[k] ?? ''])),
  updated, renderVersion, needsArt: needsArt(card), artId: card.artId || null, thumb: `/api/cards/${id}/thumb`,
  setSymbolPreset: card.setSymbolPreset || null, // the chosen Symbol design (null: Use default, or an uploaded image)
});

export const TEXT_FIELDS = ['name', 'mana', 'type', 'oracle', 'flavor', 'pt'];

/** Edit without the editor (bulk edit, Cards table): text, template, set symbol and collector fields. Returns a new card. */
export function applyPatch(card, patch = {}) {
  const next = { ...card, footer: { ...(card.footer || {}) } };
  for (const k of TEXT_FIELDS) if (patch[k] !== undefined) next[k] = String(patch[k]);
  if (patch.rulesScale !== undefined) next.rulesScale = rulesScale({ rulesScale: patch.rulesScale });
  if (patch.tokenColor !== undefined) next.tokenColor = TOKEN_FRAMES[patch.tokenColor] ? patch.tokenColor : '';
  if (patch.holoStamp !== undefined) next.holoStamp = holoStampOf(patch.holoStamp);
  if (patch.tokenText !== undefined) next.tokenText = TOKEN_TEXT.includes(patch.tokenText) ? patch.tokenText : '';
  if (patch.template !== undefined) {
    if (!TEMPLATES[patch.template]) throw badRequest('unknown template');
    next.template = patch.template;
  }
  // one set symbol at a time: an uploaded image (null: the default star) or a ready-made design
  if (patch.setSymbolId !== undefined) { next.setSymbolId = patch.setSymbolId || null; next.setSymbolPreset = null; }
  if (patch.setSymbolPreset) { next.setSymbolPreset = String(patch.setSymbolPreset); next.setSymbolId = null; }
  for (const k of FOOTER_FIELDS) if (patch.footer?.[k] !== undefined) next.footer[k] = String(patch.footer[k]);
  if (patch.footer && Object.keys(patch.footer).length) next.footerOn = true;
  return next;
}

/** Use library art on a card, placed where it sits on the source image. */
export const withArt = (card, art) => ({
  ...card, artId: art.id, artName: art.name, artInfo: { width: art.width, height: art.height }, artMode: 'match', artScale: 1, artOffsetX: 0, artOffsetY: 0,
});

/** New card from an extraction result. */
export const fromExtraction = (r, { sourceId, cropId, artId }) => ({
  name: r.name, mana: r.mana, type: r.type, oracle: r.oracle, flavor: r.flavor, pt: r.pt, template: r.template,
  sourceId, sourceTemplate: r.template, artId: artId || null, cropId, artMode: 'match', footerOn: true, footer: r.footer || {},
});

/** File name for a card PNG in downloads: safe characters, unique within `used` (a Set of lowercase names). */
export function downloadName(card, used) {
  return safeFileName(card.name, '.png', used, 'card');
}

/** File name safe on macOS and Windows from `stem` + `ext`, unique (case-insensitive) within `used` (a Set it adds to). */
export function safeFileName(stem, ext, used, fallback = 'file') {
  const base = String(stem || '').trim().replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_') || fallback;
  let name = `${base}${ext}`;
  for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base} (${k})${ext}`;
  used.add(name.toLowerCase());
  return name;
}
