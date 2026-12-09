// The Cards table as a file: export every card's data as CSV rows, and plan an import: pair each row with a saved
// card and work out which fields change. Pure functions; the CardService applies nothing itself (the UI sends the
// planned patches through the normal per-card patch, which re-renders each card).
//
// Pairing: by the "id" column when it names a saved card (files exported here have one, so renamed and duplicate-named
// cards still pair), otherwise by name (trimmed, case-insensitive). A name shared by several saved cards is ambiguous
// and skipped. Only columns present in the file are overwritten; an empty cell empties that field (except frame,
// rarity and holo stamp, which an empty cell leaves as they are).
import { badRequest } from './errors.js';
import { TEMPLATES } from './templates.js';
import { toCsv, parseCsv } from '../util/csv.js';
import { asStored } from './remembered-values.js';
import { holoStampOf } from './card.js';

export const TABLE_COLUMNS = [
  { key: 'id', header: 'id', label: 'Id', aliases: ['card id'] },
  { key: 'name', header: 'name', label: 'Name', aliases: ['card name'] },
  { key: 'mana', header: 'mana', label: 'Mana', aliases: ['mana cost', 'cost'] },
  { key: 'type', header: 'type', label: 'Type', aliases: ['type line'] },
  { key: 'oracle', header: 'rules', label: 'Rules text', aliases: ['rules text', 'oracle', 'oracle text', 'text'] },
  { key: 'flavor', header: 'flavor', label: 'Flavor', aliases: ['flavor text'] },
  { key: 'pt', header: 'pt', label: 'P/T', aliases: ['p/t', 'power/toughness'] },
  { key: 'template', header: 'frame', label: 'Frame', aliases: ['template', 'border', 'border style'] },
  { key: 'footer.rarity', header: 'rarity', label: 'Rarity' },
  { key: 'holoStamp', header: 'holo stamp', label: 'Holo stamp', aliases: ['holostamp', 'holo', 'stamp'] },
  { key: 'footer.number', header: 'number', label: 'Number', aliases: ['#', 'no', 'collector number'] },
  { key: 'footer.set', header: 'set', label: 'Set', aliases: ['set code'] },
  { key: 'footer.language', header: 'language', label: 'Language', aliases: ['lang'] },
  { key: 'footer.artist', header: 'artist', label: 'Artist' },
  { key: 'footer.year', header: 'year', label: 'Year' },
  { key: 'footer.note', header: 'note', label: 'Note' },
  { key: 'footer.copyright', header: 'copyright', label: 'Copyright' },
];

const RARITY = { c: 'C', common: 'C', u: 'U', uncommon: 'U', r: 'R', rare: 'R', m: 'M', mythic: 'M', 'mythic rare': 'M', s: 'S', special: 'S' };
const norm = (s) => String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const get = (card, key) => (key.startsWith('footer.') ? card.footer?.[key.slice(7)] : card[key]);

/** A field's value for export and comparison: frame and rarity as rendered when empty (regular, C). */
function current(card, key) {
  if (key === 'template') return card.template || 'regular';
  if (key === 'footer.rarity') return card.footer?.rarity || 'C';
  if (key === 'holoStamp') return holoStampOf(card.holoStamp);
  return String(get(card, key) ?? '');
}

/** A cell from the file → the stored value, or undefined to leave the field as it is (an empty frame or rarity: those
 * can't be empty, and a blank cell shouldn't turn a rare into a common). Throws a message for values the card can't take. */
function parseValue(key, raw) {
  const v = key === 'oracle' || key === 'flavor' ? raw.replace(/^\s+|\s+$/g, '') : raw.trim();
  if (key === 'template') {
    if (!v) return undefined;
    const t = v.toLowerCase();
    if (!TEMPLATES[t]) throw new Error(`frame must be ${Object.keys(TEMPLATES).map((k) => `"${k}"`).join(', ')}, not "${v}"`);
    return t;
  }
  if (key === 'footer.rarity') {
    if (!v) return undefined;
    const r = RARITY[v.toLowerCase()];
    if (!r) throw new Error(`rarity must be C, U, R, M or S (or common, uncommon, rare, mythic, special), not "${v}"`);
    return r;
  }
  if (key === 'holoStamp') { // blank, design (also yes/no: with design or not) or none: only rare and mythic cards show it
    if (!v) return undefined;
    const h = { blank: 'blank', no: 'blank', design: 'design', 'with design': 'design', yes: 'design', none: 'none', 'no stamp': 'none', off: 'none' }[v.toLowerCase()];
    if (!h) throw new Error(`holo stamp must be "blank", "design" or "none", not "${v}"`);
    return h;
  }
  if (key.startsWith('footer.')) return asStored(key.slice(7), v); // Set code and Language upper case, as saves store them
  return v;
}

/** records: [{id, card}] → CSV text of every card, one row each. */
export function cardsToCsv(records) {
  return toCsv([TABLE_COLUMNS.map((c) => c.header), ...records.map(({ id, card }) => TABLE_COLUMNS.map((c) => (c.key === 'id' ? id : current(card, c.key))))]);
}

/**
 * Plan an import of `text` (CSV) against the saved cards `records` ([{id, card}]).
 * → { columns: [label], ignored: [header], rows, updates: [{id, name, row, patch, changes: [{label, from, to}]}],
 *     unchanged: [{id, name, row}], unmatched: [{row, name}], ambiguous: [{row, name, count}], errors: [{row, name, message}] }
 * `row` is the line in the file (the header is line 1).
 */
export function planImport(records, text) {
  const rows = parseCsv(text);
  if (!rows.length) throw badRequest('the file is empty');
  const byHeader = new Map(TABLE_COLUMNS.flatMap((c) => [c.header, c.label, ...(c.aliases || [])].map((h) => [norm(h), c])));
  const cols = [], ignored = [];
  rows[0].forEach((h, i) => { const c = byHeader.get(norm(h)); if (c && !cols.some((x) => x.col === c)) cols.push({ col: c, i }); else if (norm(h)) ignored.push(h.trim()); });
  const idCol = cols.find((x) => x.col.key === 'id'), nameCol = cols.find((x) => x.col.key === 'name');
  if (!nameCol && !idCol) throw badRequest('the file needs a "name" column (the first line names the columns)');
  const fields = cols.filter((x) => x.col.key !== 'id');
  if (!fields.some((x) => x.col.key !== 'name') && !idCol) throw badRequest('the file has no columns to import besides "name"');

  const byId = new Map(records.map((r) => [r.id, r])), byName = new Map();
  for (const r of records) { const k = norm(r.card.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(r); }
  const plan = { columns: fields.map((x) => x.col.label), ignored, rows: rows.length - 1, updates: [], unchanged: [], unmatched: [], ambiguous: [], errors: [] };
  const pairedBy = new Map(); // card id → line that paired it

  rows.slice(1).forEach((cells, k) => {
    const row = k + 2, cellOf = (x) => cells[x.i] ?? '';
    const name = nameCol ? cellOf(nameCol).trim() : '', id = idCol ? cellOf(idCol).trim() : '';
    let rec = id && byId.get(id);
    if (!rec) {
      if (!name) return plan.errors.push({ row, name: id, message: id ? 'no saved card has this id, and the row has no name' : 'no name' });
      const found = byName.get(norm(name)) || [];
      if (found.length > 1) return plan.ambiguous.push({ row, name, count: found.length });
      if (!found.length) return plan.unmatched.push({ row, name });
      rec = found[0];
    }
    if (pairedBy.has(rec.id)) return plan.errors.push({ row, name: name || rec.card.name, message: `the same card as line ${pairedBy.get(rec.id)}` });
    pairedBy.set(rec.id, row);
    const patch = {}, changes = [];
    try {
      for (const x of fields) {
        const to = parseValue(x.col.key, cellOf(x)), from = current(rec.card, x.col.key);
        if (to === undefined || to === from) continue;
        changes.push({ label: x.col.label, from, to });
        if (x.col.key.startsWith('footer.')) (patch.footer ??= {})[x.col.key.slice(7)] = to; else patch[x.col.key] = to;
      }
    } catch (e) { return plan.errors.push({ row, name: name || rec.card.name, message: e.message }); }
    if (changes.length) plan.updates.push({ id: rec.id, name: rec.card.name || 'Untitled', row, patch, changes });
    else plan.unchanged.push({ id: rec.id, name: rec.card.name || 'Untitled', row });
  });
  return plan;
}
