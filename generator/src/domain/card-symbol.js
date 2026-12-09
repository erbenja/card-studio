// The card symbol rule (GLOSSARY.md: Assigned symbol, Default symbol): which symbol a card shows. Pure: the caller
// says which Set symbols still exist. Used by rendering, by the re-render check (does the saved image show the symbol
// the card shows now?) and by the editor's locked Set symbol field.

/** A Set code as saves store it: trimmed, upper case. */
export const setKey = (code) => String(code ?? '').trim().toUpperCase();

/**
 * → {kind: 'none'} (no collector line, so no symbol) | {kind: 'setSymbol', id, assignedTo?} (a Set symbol; assignedTo: the Set code whose Assigned symbol it is)
 *   | {kind: 'upload', id} (the card's own uploaded image) | {kind: 'star'} (the built-in star)
 * Order: the card's Set's Assigned symbol, the card's own Set symbol, its own uploaded image, the Default symbol,
 * the star. A Set symbol that no longer exists (exists(id) false) is skipped.
 * @param {{assigned?: Record<string, string>, defaultSymbol?: string|null, exists?: (id: string) => boolean}} opts
 */
export function cardSymbol(card, { assigned = {}, defaultSymbol = null, exists = () => true } = {}) {
  if (card.footerOn === false) return { kind: 'none' };
  const ok = (id) => typeof id === 'string' && id !== '' && exists(id);
  const set = setKey(card.footer?.set);
  const own = set && assigned && Object.hasOwn(assigned, set) ? assigned[set] : null;
  if (ok(own)) return { kind: 'setSymbol', id: own, assignedTo: set };
  if (ok(card.setSymbolPreset)) return { kind: 'setSymbol', id: card.setSymbolPreset };
  if (card.setSymbolId && !card.setSymbolPreset) return { kind: 'upload', id: card.setSymbolId };
  if (ok(defaultSymbol)) return { kind: 'setSymbol', id: defaultSymbol };
  return { kind: 'star' };
}

/** A cardSymbol result as one string, stored with each saved image: 'setSymbol:zesty/wedge', 'upload:abc.png', 'star', 'none'. */
export const symbolKey = (s) => (s.id ? `${s.kind}:${s.id}` : s.kind);
