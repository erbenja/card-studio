// <set-select>: the Set dropdown of the Card library and Print. A native select can't show images, so this is a button
// with a listbox popover (ARIA listbox pattern) that keeps a select's contract: `value` ('*' All sets, '' No set code,
// else a Set code), a `change` event when the user picks a Set, and setOptions() to refill it. No layout moves: the
// list floats over the page and the button keeps the width of its longest row. Set `anchor` to an element around it
// (the Card library's Set box) to open the list under that element, as wide as it.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
let uid = 0;

class SetSelect extends HTMLElement {
  #rows = []; // { value, label, count, img (URL or null) }
  #value = '*';
  #active = -1; // the highlighted row while the list is open
  #typed = ''; #typedAt = 0;

  connectedCallback() {
    if (this.btn) return;
    const id = `set-select-${++uid}`;
    this.innerHTML = `<button type="button" class="lib-sort set-select-btn" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}"><span class="set-select-face"></span></button>
      <ul class="set-select-list" id="${id}" role="listbox" popover="manual" tabindex="-1"></ul>`;
    this.btn = this.querySelector('button'); this.list = this.querySelector('ul');
    this.btn.setAttribute('aria-label', this.getAttribute('aria-label') || 'Set');
    if (this.title) { this.btn.title = this.title; this.removeAttribute('title'); }
    this.btn.addEventListener('click', () => (this.open ? this.close() : this.show()));
    this.btn.addEventListener('keydown', (e) => this.#key(e));
    this.list.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus on the button
    this.list.addEventListener('click', (e) => { const li = e.target.closest('[role=option]'); if (li) this.#choose(Number(li.dataset.i)); });
    this.list.addEventListener('pointermove', (e) => { const li = e.target.closest('[role=option]'); if (li) this.#highlight(Number(li.dataset.i)); });
    this.outside = (e) => { if (!this.contains(e.target)) this.close(); };
    this.moved = (e) => { if (!this.list.contains(e.target)) this.close(); }; // the list is placed once: close it when the page scrolls or resizes
    this.#draw();
  }

  get value() { return this.#value; }
  set value(v) { this.#value = this.#rows.some((r) => r.value === v) || !this.#rows.length ? String(v) : '*'; this.#draw(); }
  get open() { return this.btn?.getAttribute('aria-expanded') === 'true'; }

  /** Refill the rows; keeps the chosen Set when it is still there, otherwise All sets. */
  setOptions(rows) {
    this.#rows = rows;
    if (!rows.some((r) => r.value === this.#value)) this.#value = '*';
    this.#draw();
  }

  #rowHtml = (r) => `${r.img ? `<img class="set-select-sym" src="${esc(r.img)}" alt="">` : '<span class="set-select-sym"></span>'}<span class="set-select-label">${esc(r.label)}</span><span class="set-select-count">${r.count}</span>`;

  #draw() {
    if (!this.btn) return;
    const at = this.#rows.findIndex((r) => r.value === this.#value);
    // every row stacked in the button, only the chosen one visible: the button keeps the width of the longest
    this.btn.querySelector('.set-select-face').innerHTML = this.#rows.map((r, i) => `<span class="set-select-row${i === at ? '' : ' off'}">${this.#rowHtml(r)}</span>`).join('');
    this.list.innerHTML = this.#rows.map((r, i) => `<li role="option" id="${this.list.id}-${i}" data-i="${i}" aria-selected="${i === at}">${this.#rowHtml(r)}</li>`).join('');
    if (this.open) this.#highlight(this.#active);
  }

  show() {
    if (this.open || !this.#rows.length) return;
    const r = (this.anchor || this.btn).getBoundingClientRect();
    this.list.style.minWidth = `${r.width}px`;
    this.list.style.left = `${r.left}px`;
    this.list.style.top = `${r.bottom + 4}px`;
    this.list.style.maxHeight = `${Math.max(120, innerHeight - r.bottom - 16)}px`;
    this.list.showPopover();
    this.btn.setAttribute('aria-expanded', 'true');
    this.#highlight(Math.max(0, this.#rows.findIndex((x) => x.value === this.#value)));
    document.addEventListener('pointerdown', this.outside, true);
    addEventListener('scroll', this.moved, true); addEventListener('resize', this.moved);
  }

  close() {
    if (!this.open) return;
    this.list.hidePopover();
    this.btn.setAttribute('aria-expanded', 'false');
    this.btn.removeAttribute('aria-activedescendant');
    document.removeEventListener('pointerdown', this.outside, true);
    removeEventListener('scroll', this.moved, true); removeEventListener('resize', this.moved);
  }

  #highlight(i) {
    this.#active = i;
    for (const li of this.list.children) li.classList.toggle('active', Number(li.dataset.i) === i);
    const li = this.list.children[i];
    if (li) { this.btn.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); }
  }

  #choose(i) {
    const r = this.#rows[i];
    this.close();
    if (!r || r.value === this.#value) return;
    this.#value = r.value;
    this.#draw();
    this.dispatchEvent(new Event('change', { bubbles: true }));
  }

  #key(e) {
    const n = this.#rows.length, open = this.open;
    const go = (i) => { e.preventDefault(); if (!open) this.show(); this.#highlight(Math.max(0, Math.min(n - 1, i))); };
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); this.close(); } // not the dialog's Esc
    else if (e.key === 'Tab') this.close();
    else if ((e.key === 'Enter' || e.key === ' ') && open) { e.preventDefault(); this.#choose(this.#active); }
    else if (e.key === 'Enter' || e.key === ' ' || (e.key === 'ArrowDown' && e.altKey)) { e.preventDefault(); this.show(); }
    else if (e.key === 'ArrowDown') go(open ? this.#active + 1 : this.#active);
    else if (e.key === 'ArrowUp') go(open ? this.#active - 1 : this.#active);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(n - 1);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { // type-to-jump by Set code prefix
      e.preventDefault();
      this.#typed = (performance.now() - this.#typedAt > 800 ? '' : this.#typed) + e.key.toLowerCase();
      this.#typedAt = performance.now();
      const i = this.#rows.findIndex((r) => r.value !== '*' && r.value && r.value.toLowerCase().startsWith(this.#typed));
      if (i >= 0) go(i);
    }
  }
}
customElements.define('set-select', SetSelect);
