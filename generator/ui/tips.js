// Hints for new users: a welcome tour of the editor, and a short tip the first time a feature is met. Each tip is shown
// once; the ones seen (and "tips off") are kept in the workspace settings (seenTips, tipsOff), so they don't come back.
//
// A tip is a small popup pointing at an element. It is a popover (top layer, position fixed), so it never moves the
// page; when its element is inside a dialog it is moved into that dialog first, because a modal dialog makes everything
// outside it inert. Only one tip shows at a time; others wait their turn.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// on screen: has a size, isn't hidden, and is inside the window (not scrolled away)
const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden'; };

/**
 * @param {{ save: (key: string, value: unknown) => void }} opts  save: store a setting (workspace settings.json)
 */
export function createTips({ save }) {
  let seen = new Set(), off = false, current = null;
  const queue = [];
  const box = Object.assign(document.createElement('div'), { className: 'tip', popover: 'manual' });
  box.setAttribute('role', 'dialog');
  // tour highlight: a full-window layer whose hole (the ring) outlines the element; its shadow shades the rest
  const ring = Object.assign(document.createElement('div'), { className: 'tour-shade', popover: 'manual' });
  const hole = Object.assign(document.createElement('div'), { className: 'tour-ring' });
  ring.append(hole);
  document.body.append(box, ring);

  const markSeen = (id) => { if (id && !seen.has(id)) { seen.add(id); save('seenTips', [...seen]); } };

  function place() {
    if (!current) return;
    const a = current.anchor.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, gap = 12;
    const clampX = (x) => Math.max(8, Math.min(x, innerWidth - w - 8)), clampY = (y) => Math.max(8, Math.min(y, innerHeight - h - 8));
    let side;
    if (a.bottom + gap + h <= innerHeight - 8) side = 'below';
    else if (a.top - gap - h >= 8) side = 'above';
    else side = innerWidth - a.right >= a.left ? 'right' : 'left'; // a tall element (the card preview): beside it
    const pos = { below: [clampX(a.left + a.width / 2 - w / 2), a.bottom + gap], above: [clampX(a.left + a.width / 2 - w / 2), a.top - gap - h],
      right: [clampX(a.right + gap), clampY(a.top + a.height / 2 - h / 2)], left: [clampX(a.left - gap - w), clampY(a.top + a.height / 2 - h / 2)] }[side];
    box.style.left = `${pos[0]}px`; box.style.top = `${pos[1]}px`;
    box.dataset.side = side;
    if (current.ring) Object.assign(hole.style, { top: `${a.top - 4}px`, left: `${a.left - 4}px`, width: `${a.width + 8}px`, height: `${a.height + 8}px` });
  }

  function close({ seen: wasSeen = true } = {}) {
    if (!current) return;
    const c = current; current = null;
    c.dialog?.removeEventListener('close', c.onDialogClose);
    if (box.matches(':popover-open')) box.hidePopover();
    if (ring.matches(':popover-open')) ring.hidePopover();
    if (wasSeen) markSeen(c.id);
    const next = queue.shift();
    if (next) setTimeout(() => open(next), 250);
  }

  /** Show a tip now. t: { id, anchor (element or selector), title, text (HTML), actions: [{label, run, primary}], ring, step } */
  function open(t) {
    const anchor = typeof t.anchor === 'string' ? document.querySelector(t.anchor) : t.anchor;
    if (!visible(anchor)) return; // not on screen right now: try again the next time the feature is used
    const modal = document.querySelector('dialog:modal');
    if (modal && !modal.contains(anchor)) return; // behind an open window: later
    const dialog = anchor.closest('dialog');
    const host = dialog || document.body;
    if (box.parentElement !== host) host.append(box, ring);
    current = { ...t, anchor, dialog, onDialogClose: () => close() };
    dialog?.addEventListener('close', current.onDialogClose);
    const actions = t.actions || [{ label: 'Got it', primary: true }];
    box.innerHTML = `<button type="button" class="tip-close" data-tip-close aria-label="Close" title="Close">✕</button>
      ${t.step ? `<span class="tip-step">${esc(t.step)}</span>` : ''}<b>${esc(t.title)}</b><p>${t.text}</p>
      <div class="tip-actions">${actions.map((a, i) => `<button type="button" class="btn small${a.primary ? ' primary' : ' ghost'}" data-tip-action="${i}">${esc(a.label)}</button>`).join('')}
      ${t.id && !t.tour ? '<button type="button" class="link-btn tip-off" data-tip-off>Turn off tips</button>' : ''}</div>`;
    box.onclick = (e) => {
      if (e.target.closest('[data-tip-close]')) return t.onSkip ? t.onSkip() : close();
      if (e.target.closest('[data-tip-off]')) { setOff(true); return close(); }
      const i = e.target.closest('[data-tip-action]')?.dataset.tipAction;
      if (i === undefined) return;
      const a = actions[i];
      if (a.keepOpen) return a.run?.();
      close(); a.run?.();
    };
    if (t.ring) ring.showPopover(); // first, so the tip lies above the outline's shade
    box.showPopover();
    place();
    box.querySelector('.btn')?.focus({ preventScroll: true });
  }

  /** A first-time tip: shown once (not when tips are off or it was seen), after the layout settles. */
  function hint(id, anchor, title, text, extra = {}) {
    if (off || seen.has(id)) return;
    const t = { id, anchor, title, text, ...extra };
    const wait = () => { if (current.id !== id && !queue.some((q) => q.id === id)) queue.push(t); }; // after the one showing
    if (current) return wait();
    setTimeout(() => { if (seen.has(id) || off) return; if (current) wait(); else open(t); }, extra.delay ?? 350);
  }

  /** The guided tour: steps [{anchor, title, text}], each with the element outlined. Always shows (asked for). */
  function tour(steps, { onEnd } = {}) {
    close({ seen: false }); queue.length = 0;
    const shown = steps.filter((s) => visible(document.querySelector(s.anchor)));
    const end = () => { close({ seen: false }); markSeen('tour'); onEnd?.(); };
    const go = (k) => {
      close({ seen: false });
      const s = shown[k], last = k === shown.length - 1;
      open({ ...s, tour: true, ring: true, step: `${k + 1} of ${shown.length}`, onSkip: end,
        actions: [...(k ? [{ label: 'Back', run: () => go(k - 1), keepOpen: true }] : []),
          last ? { label: 'Done', primary: true, run: end, keepOpen: true } : { label: 'Next', primary: true, run: () => go(k + 1), keepOpen: true },
          ...(last ? [] : [{ label: 'Skip tour', run: end, keepOpen: true }])] });
    };
    if (shown.length) go(0);
  }

  function setOff(v) { off = !!v; save('tipsOff', off); if (off) { queue.length = 0; close({ seen: false }); } }

  addEventListener('resize', place);
  addEventListener('scroll', place, true);

  return {
    hint, tour, close,
    /** Settings from the workspace: seenTips, tipsOff. */
    apply(s) { seen = new Set(Array.isArray(s.seenTips) ? s.seenTips : []); off = s.tipsOff === true; },
    get off() { return off; },
    setOff,
    seen: (id) => seen.has(id),
    /** Show every tip again (and the welcome). */
    reset() { seen = new Set(); save('seenTips', []); },
  };
}
