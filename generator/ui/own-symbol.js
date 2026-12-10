// The Own symbol control (GLOSSARY.md: Own symbol), shared by the editor and bulk Edit: one button showing a symbol's
// thumbnail, its name (cut off with "…") and ▾, plus a lock icon while locked. It opens a popover menu: a note on top
// (hidden while empty), then Choose / Upload / Use default. The markup lives in index.html:
//
//   <div class="field">            ← `root`: anything around the control, its menu and its file input
//     <button class="own-symbol" popovertarget="…"><img><span class="own-name"></span><svg class="own-lock off">…</svg></button>
//     <div class="menu own-symbol-menu" popover><p class="menu-note" hidden></p>
//       <button class="menu-item" data-act="choose">…</button><button class="menu-item" data-act="upload">…</button>
//       <button class="menu-item" data-act="default">…<span class="default-line"></span></button></div>
//     <input type="file" accept="image/*" hidden>
//   </div>
//
// The caller decides what the items do and what the control shows; this keeps the look and behavior in one place.

/**
 * Wire the Own symbol control in `root`.
 * @param {Element} root
 * @param {{ choose: () => void, upload: (file: File) => void, useDefault: () => void }} actions
 *   choose: Choose was picked; upload: Upload was picked and a file chosen; useDefault: Use default was picked.
 * @returns {{ show(view: { url: string, label: string, title: string, locked?: boolean, note?: string, canDefault?: boolean, defaultLine?: string }): void }}
 *   show: the symbol's thumbnail `url` and `label`, the tooltip `title`; `locked` dims it with a lock icon and disables
 *   the items; `note` goes on top of the menu; `canDefault` offers Use default, whose line is `defaultLine`.
 */
export function ownSymbolControl(root, { choose, upload, useDefault }) {
  const btn = root.querySelector('.own-symbol'), menu = root.querySelector('.own-symbol-menu'), file = root.querySelector('input[type=file]');
  const note = menu.querySelector('.menu-note'), item = (act) => menu.querySelector(`[data-act="${act}"]`);
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('.menu-item');
    if (!b) return;
    menu.hidePopover();
    if (b.dataset.act === 'choose') choose();
    else if (b.dataset.act === 'upload') file.click();
    else if (b.dataset.act === 'default') useDefault();
  });
  file.addEventListener('change', () => {
    const f = file.files[0];
    file.value = '';
    if (f) upload(f);
  });
  return {
    show({ url, label, title, locked = false, note: text = '', canDefault = true, defaultLine = '' }) {
      btn.querySelector('img').src = url;
      btn.querySelector('.own-name').textContent = label;
      btn.classList.toggle('locked', locked);
      btn.querySelector('.own-lock').classList.toggle('off', !locked); // its place stays: the name doesn't move
      btn.title = title;
      btn.setAttribute('aria-label', `Own symbol: ${label}${locked ? ', locked' : ''}`);
      for (const b of menu.querySelectorAll('.menu-item')) b.disabled = locked;
      note.hidden = !text;
      note.textContent = text;
      item('default').hidden = !canDefault;
      item('default').querySelector('.default-line').textContent = defaultLine;
    },
  };
}
