// Remembered values (GLOSSARY.md, docs/adr/0001-remembered-values-are-a-stored-list.md): the values of four
// collector-line fields the Studio offers as suggestions, kept as their own list per field in the settings.
//   lists: { set: [...], language: [...], artist: [...], copyright: [...] }, most recently used first.

export const REMEMBERED_FIELDS = ['set', 'language', 'artist', 'copyright'];
export const REMEMBERED_LIMIT = 10;

const CODE_FIELDS = new Set(['set', 'language']); // codes: upper case, so compared ignoring case

/** A collector-line value as saves store and remember it: trimmed, Set code and Language in upper case. */
export const asStored = (field, value) => { const text = String(value ?? '').trim(); return CODE_FIELDS.has(field) ? text.toUpperCase() : text; };

/** The lists with this card's non-empty values moved to the top. */
export function rememberCard(lists, card) {
  const next = {};
  for (const k of REMEMBERED_FIELDS) {
    const v = asStored(k, card.footer?.[k]);
    next[k] = (v ? [v, ...(lists[k] || []).filter((x) => x !== v)] : [...(lists[k] || [])]).slice(0, REMEMBERED_LIMIT);
  }
  return next;
}

/** The card with its Set code and Language trimmed and in upper case, as every save stores them. */
export function withUpperCaseCodes(card) {
  if (!card.footer) return card;
  const footer = { ...card.footer };
  for (const k of CODE_FIELDS) if (typeof footer[k] === 'string') footer[k] = asStored(k, footer[k]);
  return { ...card, footer };
}

/** The lists as saved cards ({card, updated}) give them, the most recently updated first: the one-time fill. */
export function listsFromCards(records) {
  const oldestFirst = [...records].sort((a, b) => String(a.updated).localeCompare(String(b.updated)));
  return oldestFirst.reduce((lists, r) => rememberCard(lists, r.card), rememberCard({}, {}));
}

/** A settings file's lists merged into the current ones: the current values keep their place first, then the file's
 *  values not already there, in its order; the same rules and limit as recording. */
export function mergeLists(current, incoming) {
  const next = {};
  for (const k of REMEMBERED_FIELDS) {
    const list = [...(current[k] || [])];
    const theirs = Array.isArray(incoming?.[k]) ? incoming[k] : [];
    for (const v of theirs.filter((x) => typeof x === 'string').map((x) => asStored(k, x))) if (v && !list.includes(v)) list.push(v);
    next[k] = list.slice(0, REMEMBERED_LIMIT);
  }
  return next;
}
