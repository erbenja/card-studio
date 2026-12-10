// The Own symbol control (GLOSSARY.md: Own symbol), shared by the editor, bulk Edit and the Card library's Table: one
// button showing a symbol's thumbnail, its name (cut off with "…") and ▾, plus a lock icon while locked. It opens a
// popover menu: a note on top (hidden while empty), then Choose / Upload / Use default. The markup:
//
//   <div class="field">            ← `root`: anything around the control, its menu and its file input
//     <button class="own-symbol" popovertarget="…"><img><span class="own-name"></span><svg class="own-lock off">…</svg></button>
//     <div class="menu own-symbol-menu" popover><p class="menu-note" hidden></p>
//       <button class="menu-item" data-act="choose">…</button><button class="menu-item" data-act="upload">…</button>
//       <button class="menu-item" data-act="default">…<span class="default-line"></span></button></div>
//     <input type="file" accept="image/*" hidden>
//   </div>
//
// Two ways in. ownSymbolControl: one control and its own menu, both in index.html (the editor, bulk Edit). For many
// rows drawn again often (the Table), ownSymbolButton gives a row's button as markup, and ownSymbolRows serves every
// row's button with one menu (and file input) in index.html, opened for the row whose button was clicked.
// The caller decides what the items do and what the control shows; this keeps the look and behavior in one place.

/**
 * What a control shows.
 * @typedef {{ url: string, label: string, title: string, locked?: boolean, note?: string, canDefault?: boolean, defaultLine?: string }} OwnSymbolView
 *   the symbol's thumbnail `url` and `label`, the tooltip `title`; `locked` dims it with a lock icon and disables the
 *   items; `note` goes on top of the menu; `canDefault` offers Use default, whose line is `defaultLine`.
 */

const LOCK = '<svg class="own-lock off" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Show `view` on a control's button. */
export function showOwnSymbolButton(btn, { url, label, title, locked = false }) {
  btn.querySelector('img').src = url;
  btn.querySelector('.own-name').textContent = label;
  btn.classList.toggle('locked', locked);
  btn.querySelector('.own-lock').classList.toggle('off', !locked); // its place stays: the name doesn't move
  btn.title = title;
  btn.setAttribute('aria-label', `Own symbol: ${label}${locked ? ', locked' : ''}`);
}
function showMenu(menu, { locked = false, note: text = '', canDefault = true, defaultLine = '' }) {
  const note = menu.querySelector('.menu-note'), item = menu.querySelector('[data-act="default"]');
  for (const b of menu.querySelectorAll('.menu-item')) b.disabled = locked;
  note.hidden = !text;
  note.textContent = text;
  item.hidden = !canDefault;
  item.querySelector('.default-line').textContent = defaultLine;
}
/** Wire a menu's items: `target()` names what they act on (the control), passed to each action. */
function wireMenu(root, target, { choose, upload, useDefault }) {
  const menu = root.querySelector('.own-symbol-menu'), file = root.querySelector('input[type=file]');
  let uploadFor = null; // the control Upload was picked for, while the file picker is open
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('.menu-item');
    if (!b) return;
    const t = target();
    menu.hidePopover();
    if (b.dataset.act === 'choose') choose(t);
    else if (b.dataset.act === 'upload') { uploadFor = t; file.click(); }
    else if (b.dataset.act === 'default') useDefault(t);
  });
  file.addEventListener('change', () => {
    const f = file.files[0];
    file.value = '';
    if (f) upload(uploadFor, f);
  });
  return menu;
}

/**
 * Wire the Own symbol control in `root`.
 * @param {Element} root
 * @param {{ choose: () => void, upload: (file: File) => void, useDefault: () => void }} actions
 *   choose: Choose was picked; upload: Upload was picked and a file chosen; useDefault: Use default was picked.
 * @returns {{ show(view: OwnSymbolView): void }}
 */
export function ownSymbolControl(root, { choose, upload, useDefault }) {
  const btn = root.querySelector('.own-symbol');
  const menu = wireMenu(root, () => btn, { choose: () => choose(), upload: (_, f) => upload(f), useDefault: () => useDefault() });
  return { show(view) { showOwnSymbolButton(btn, view); showMenu(menu, view); } };
}

/** A row's Own symbol button as markup, showing `view`, opening the menu with id `menuId` (see ownSymbolRows). */
export function ownSymbolButton(view, menuId) {
  const { url, label, title, locked = false } = view;
  return `<button type="button" class="own-symbol${locked ? ' locked' : ''}" popovertarget="${esc(menuId)}" title="${esc(title)}" aria-label="${esc(`Own symbol: ${label}${locked ? ', locked' : ''}`)}">`
    + `<img alt="" src="${esc(url)}" width="18" height="18"><span class="own-name">${esc(label)}</span>${LOCK.replace(' off', locked ? '' : ' off')}</button>`;
}

/**
 * Serve every Own symbol button in `rows` (drawn with ownSymbolButton) with the one menu in `root`.
 * @param {Element} rows  where the buttons are
 * @param {Element} root  the menu and its file input
 * @param {{ view: (btn: Element) => OwnSymbolView, choose: (btn: Element) => void, upload: (btn: Element, file: File) => void, useDefault: (btn: Element) => void }} actions
 *   view: what the clicked button's menu shows; the others as in ownSymbolControl, for the button the menu opened for.
 * @returns {{ button: () => Element | null }} the button the menu was last opened for
 */
export function ownSymbolRows(rows, root, { view, ...actions }) {
  let current = null;
  const menu = wireMenu(root, () => current, actions);
  // the click comes before the button opens the menu: fill it for this row first
  rows.addEventListener('click', (e) => {
    const btn = e.target.closest('.own-symbol');
    if (btn) { current = btn; showMenu(menu, view(btn)); }
  });
  return { button: () => current };
}
