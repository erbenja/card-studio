// The Studio's own suggestion list under a text field (the browser's datalist didn't scroll with the arrow keys).
// Focus or typing opens it; typing filters it (matches at the start first, and the first match is ready for Enter);
// arrows move the highlight, Enter or a click picks it, Esc closes. It floats over the page (a popover beside the field,
// so it also works inside a modal dialog) and follows the field when the page scrolls or resizes. It listens to the
// window only while open, so a list on a field that is later removed (a re-rendered table row) leaves nothing behind.
//
// Keys it doesn't use (Enter with nothing highlighted, Backspace…) are left to the field's own handlers; a key it used
// has preventDefault() called, so those handlers can skip it with `if (e.defaultPrevented) return`.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
let uid = 0;

/** Values that match `query`: those starting with it first, then those containing it, each in the list's order. */
function filterSuggestions(values, query) {
  const q = query.trim().toLowerCase();
  if (!q) return values;
  const starts = values.filter((v) => v.toLowerCase().startsWith(q));
  return [...starts, ...values.filter((v) => !v.toLowerCase().startsWith(q) && v.toLowerCase().includes(q))];
}

/**
 * Attach a suggestion list to `input`.
 * @param {HTMLInputElement} input
 * @param {{ values: () => string[], onPick: (value: string) => void, anchor?: Element, menu?: HTMLElement,
 *   emptyText?: (typed: string) => string, label?: string, image?: ((value: string) => string|null) | null }} opts
 *   values: the current suggestions, in order; onPick: a value was chosen (Enter or a click);
 *   anchor: the list is placed under it and as wide as it (default the input); menu: an existing popover element to use;
 *   emptyText: the message when nothing matches (typed = the field's trimmed text);
 *   image: an image URL to show before a value (null: none), in a slot of fixed width so values stay aligned.
 * @returns {{ open(): void, close(): void, toggle(): void, refresh(): void, readonly isOpen: boolean }}
 */
export function attachSuggestions(input, { values, onPick, anchor = input, menu = null, emptyText = () => 'No suggestions', label = 'Suggestions', image = null }) {
  if (!menu) {
    menu = document.createElement('div');
    menu.className = 'sub-menu';
    menu.id = `suggest-list-${++uid}`;
    menu.setAttribute('popover', 'manual');
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', label);
    input.after(menu);
  }
  Object.entries({ autocomplete: 'off', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': menu.id })
    .forEach(([k, v]) => { if (!input.hasAttribute(k)) input.setAttribute(k, v); });
  let active = -1;
  const isOpen = () => menu.matches(':popover-open');

  function render() {
    const typed = input.value.trim();
    const list = filterSuggestions(values(), typed);
    const img = (s) => { if (!image) return ''; const u = image(s); return u ? `<img class="sub-sym" src="${esc(u)}" alt="">` : '<span class="sub-sym"></span>'; };
    menu.innerHTML = list.length ? list.map((s) => `<div class="sub-opt" role="option" data-v="${esc(s)}">${img(s)}${esc(s)}</div>`).join('')
      : `<div class="sub-empty">${esc(emptyText(typed))}</div>`;
    active = typed && list.length ? 0 : -1; // typing: the first match is ready for Enter
    mark();
  }
  function mark() {
    [...menu.querySelectorAll('.sub-opt')].forEach((o, i) => { o.classList.toggle('active', i === active); o.setAttribute('aria-selected', String(i === active)); });
    menu.querySelector('.sub-opt.active')?.scrollIntoView({ block: 'nearest' });
  }
  function place() { // under the anchor, as wide as it
    const r = anchor.getBoundingClientRect();
    Object.assign(menu.style, { left: `${r.left}px`, top: `${r.bottom + 4}px`, width: `${r.width}px`, maxHeight: `${Math.max(120, Math.min(260, innerHeight - r.bottom - 16))}px` });
  }
  const onResize = () => (input.isConnected ? place() : close()); // a field removed while open: stop listening
  const onScroll = (e) => { if (e.target !== menu) onResize(); }; // follows the field; its own scrolling is left alone
  function open() {
    if (!isOpen()) { menu.showPopover(); addEventListener('resize', onResize); addEventListener('scroll', onScroll, true); }
    place();
    input.setAttribute('aria-expanded', 'true');
    render();
  }
  function close() {
    if (isOpen()) menu.hidePopover();
    removeEventListener('resize', onResize); removeEventListener('scroll', onScroll, true);
    active = -1; input.setAttribute('aria-expanded', 'false');
  }

  input.addEventListener('input', open);
  input.addEventListener('focus', open);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    const items = isOpen() ? [...menu.querySelectorAll('.sub-opt')] : [];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { // browse the suggestions; the list scrolls with the highlight
      e.preventDefault();
      if (!isOpen()) return open();
      if (!items.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      mark();
    } else if (e.key === 'Escape' && isOpen()) { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Enter' && items[active]) { e.preventDefault(); onPick(items[active].dataset.v); }
  });
  menu.addEventListener('mousedown', (e) => e.preventDefault()); // keep the focus in the field
  menu.addEventListener('click', (e) => { const o = e.target.closest('.sub-opt'); if (o) onPick(o.dataset.v); });

  return {
    open, close,
    toggle() { if (isOpen()) close(); else { input.focus(); open(); } },
    refresh() { if (isOpen()) render(); },
    get isOpen() { return isOpen(); },
  };
}
