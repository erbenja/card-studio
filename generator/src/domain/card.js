// The Studio's card record and the rules applied to it. Pure functions: no files, no rendering.
//
// Card fields: name, mana, type, oracle, flavor, pt, template ('regular' | 'borderless'),
//   art: artId, artName, artInfo, artMode ('fit' | 'match'), artScale (1 = fit / matched size), artOffsetX/Y (card px),
//   source (opened from a card image): sourceId, sourceTemplate, cropId,
//   collector line: footerOn, footer { rarity, number, set, language, artist, year, note, copyright },
//   set symbol: setSymbolPreset (a ready-made design, 'set/design', in the card's rarity) or setSymbolId (an uploaded image).
import { TEMPLATES } from './templates.js';
import { badRequest } from './errors.js';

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

/** Text part of the renderer input (art and set symbol are resolved by the services). */
export function toRenderText(card) {
  const footer = renderFooter(card);
  return { name: card.name || '', mana: card.mana || '', type: card.type || '', rules: rulesText(card), pt: card.pt || '', artist: footer?.artist || '', footer };
}

/** Opened from a card image, but the original art has not been found yet. */
export const needsArt = (card) => !!card.sourceId && (!card.artId || card.artId === card.cropId);

/** Library listing entry: what the Cards grid and table show (no art or source details). */
export const summary = (id, card, updated) => ({
  id, name: card.name, type: card.type, mana: card.mana, oracle: card.oracle || '', flavor: card.flavor || '', pt: card.pt || '',
  template: card.template || 'regular', footerOn: card.footerOn !== false,
  footer: Object.fromEntries(FOOTER_FIELDS.map((k) => [k, card.footer?.[k] ?? ''])),
  updated, needsArt: needsArt(card), artId: card.artId || null, thumb: `/api/cards/${id}/thumb`,
});

export const TEXT_FIELDS = ['name', 'mana', 'type', 'oracle', 'flavor', 'pt'];

/** Edit without the editor (bulk edit, Cards table): text, template, set symbol and collector fields. Returns a new card. */
export function applyPatch(card, patch = {}) {
  const next = { ...card, footer: { ...(card.footer || {}) } };
  for (const k of TEXT_FIELDS) if (patch[k] !== undefined) next[k] = String(patch[k]);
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
