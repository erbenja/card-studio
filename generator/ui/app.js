// Card Studio front end: edit a card, live re-render through the local server, open/extract card images,
// pair hi-res art, save to the library, download the PNG.
import { randomCard } from './random-card.js';
import { textHelpHtml, textHelpText, TEXT_HELP_EXAMPLE } from './text-help.js';
import { cardStats, compareManaCosts, setCode, isToken, COLORS } from './card-stats.js';
import { cardSymbol, setKey } from './domain/card-symbol.js';
import './set-select.js';
import { ownSymbolControl, ownSymbolButton, ownSymbolRows, showOwnSymbolButton } from './own-symbol.js';
import { attachSuggestions } from './suggest-list.js';
import { createTips } from './tips.js';

const $ = (s) => document.querySelector(s);
const form = $('#editor');
const tips = createTips({ save: (k, v) => saveSetting(k, v) }); // first-time tips and the tour (ui/tips.js)

const BLANK = () => ({
  name: '', mana: '', type: '', oracle: '', flavor: '', pt: '', template: 'regular',
  rulesScale: 1, tokenColor: '', tokenText: '', artId: null, artInfo: null, artName: '', cropId: null, artMode: 'fit', artScale: 1, artOffsetX: 0, artOffsetY: 0, sourceId: null, sourceTemplate: null,
  holoStamp: 'blank', footerOn: true, footer: { rarity: 'C', number: '', set: '', language: 'EN', artist: '', year: String(new Date().getFullYear()), note: '', copyright: '' },
  setSymbolId: null, setSymbolPreset: null,
});
let randomNew = true; // settings.json randomNewCard: a new card starts with random values (false: blank)
const STARTER = () => (randomNew ? { ...BLANK(), ...randomCard() } : BLANK());
/** Editor state for a fresh card. `starter` remembers it untouched, so leaving it doesn't ask to save. */
const starterState = () => { const card = STARTER(); return { id: null, card, starter: JSON.stringify(card), warnings: [], renderNotes: [], dirty: false, clean: null }; };

let state = starterState();
let config = { templates: {}, ocr: true };
let lastPng = null;          // Blob of the latest render
let renderTimer = null, rendering = false, renderAgain = false;
let view = 'new';

// ---------- small utilities ----------
const toast = (msg, kind = '') => {
  const t = $('#toast'); t.textContent = msg; t.className = `toast show ${kind}`;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = 'toast'), kind === 'error' ? 5000 : 2200);
};
const status = (html, kind = '') => { const s = $('#status'); s.innerHTML = html; s.className = `status ${kind}`; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slug = (s) => (s || 'card').trim().replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'card';
/** Places a popover menu under its button each time it opens (above it when there is no room below): right-aligned with
 *  the button, or left-aligned (kept on screen). `button`: a selector, or a function giving the button (a menu shared by
 *  many buttons). */
function placeMenuUnder(menu, button, align = 'right') {
  $(menu).addEventListener('toggle', (e) => {
    if (e.newState !== 'open') return;
    const r = (typeof button === 'function' ? button() : $(button)).getBoundingClientRect(), m = $(menu);
    const below = r.bottom + 6, above = r.top - 6 - m.offsetHeight;
    m.style.top = `${below + m.offsetHeight > innerHeight - 8 && above >= 8 ? above : below}px`;
    m.style.left = `${Math.max(8, align === 'right' ? r.right - m.offsetWidth : Math.min(r.left, innerWidth - m.offsetWidth - 8))}px`;
  });
}
async function api(path, opts = {}) {
  let res;
  try { res = await fetch(path, opts); }
  catch (e) { reportError('warn', `request failed: ${opts.method || 'GET'} ${path}: ${e.message}`); throw e; }
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { msg = (await res.json()).error || msg; } catch {}
    if (res.status >= 500) reportError('warn', `${opts.method || 'GET'} ${path} → ${res.status}: ${msg}`); // the server logs details too
    throw new Error(msg);
  }
  // a card saved, changed or paired with art records its Remembered values (other card POSTs only cost a refetch)
  if (opts.method === 'POST' && (path.startsWith('/api/cards') || path === '/api/art/pair')) rememberedChanged();
  return res;
}
// Errors in the page go to the Studio's log files (Download logs), where they can be analyzed with the server side.
let reported = 0;
// The version this page belongs to, stamped in by the server ('dev' when the page wasn't served by the Studio).
const CLIENT_VERSION = /^\d/.test(document.querySelector('meta[name=app-version]')?.content || '') ? document.querySelector('meta[name=app-version]').content : 'dev';
function reportError(level, message, stack) {
  if (++reported > 50) return; // a broken loop must not flood the log
  fetch('/api/logs/client', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ level, message, stack, url: location.href, version: CLIENT_VERSION }) }).catch(() => {});
}
window.addEventListener('error', (e) => reportError('error', e.message || 'page error', e.error?.stack || `${e.filename}:${e.lineno}:${e.colno}`));
window.addEventListener('unhandledrejection', (e) => reportError('error', `unhandled rejection: ${e.reason?.message || e.reason}`, e.reason?.stack));
async function upload(file) {
  const res = await api(`/api/upload?name=${encodeURIComponent(file.name || 'image.png')}`, { method: 'POST', body: file });
  return res.json();
}
const getPath = (obj, key) => key.split('.').reduce((o, k) => o?.[k], obj);
const setPath = (obj, key, v) => { const ks = key.split('.'); const last = ks.pop(); ks.reduce((o, k) => (o[k] ??= {}), obj)[last] = v; };

// ---------- form <-> state ----------
function fillForm() {
  const c = state.card;
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'radio') el.checked = getPath(c, el.name) === el.value;
    else if (el.type === 'checkbox') el.checked = !!getPath(c, el.name);
    else el.value = getPath(c, el.name) ?? '';
  }
  recordHistory();
  setSeg('#templateSeg', isToken(c.template) ? 'token' : c.template); // the token frames share one button
  updateArtUI(); updateFooterUI(); updateSourceUI(); updateTitle(); updateTypeUI(); syncRulesSizeUI();
  const tok = isToken(state.card.template);
  $('#tokenColorField').hidden = !tok;
  if (tok) { $('#tokenFrame').value = state.card.template; $('#tokenTextField').hidden = state.card.template !== 'token-full'; }
  scanTokens();
}
// text size of the rules text box, % of normal (the card stores a factor: 1 = 100%)
function syncRulesSizeUI() {
  const pct = Math.round((Number(state.card.rulesScale) || 1) * 100);
  $('#rulesSizeRange').value = pct;
  if (document.activeElement !== $('#rulesSizePct')) $('#rulesSizePct').value = pct;
  $('#btnRulesSizeReset').hidden = pct === 100;
}
function setRulesSize(pct, opts) {
  state.card.rulesScale = Math.min(140, Math.max(60, Math.round(pct))) / 100;
  syncRulesSizeUI(); changed(opts);
}
$('#rulesSizeRange').addEventListener('input', (e) => setRulesSize(Number(e.target.value), { soon: true }));
$('#rulesSizePct').addEventListener('change', (e) => { const v = Number(e.target.value); if (v > 0) setRulesSize(v); else syncRulesSizeUI(); });
$('#btnRulesSizeReset').addEventListener('click', () => setRulesSize(100, { now: true }));
form.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.name) return;
  setPath(state.card, el.name, el.type === 'checkbox' ? el.checked : el.value);
  if (['footerOn', 'footer.rarity', 'footer.set'].includes(el.name)) updateFooterUI(); // the symbol thumbnail follows the rarity and the Set's Assigned symbol
  if (el.name === 'name') updateTitle();
  if (el.name === 'type') updateTypeUI();
  if (el.name === 'oracle') scanTokens();
  changed();
});
// "Unsaved changes" means the card differs from how it was last opened or saved (state.clean, its JSON), so a click
// that changes nothing, or an edit undone by hand, doesn't count. state.clean null: nothing saved to compare with.
const snap = (card) => JSON.stringify(card);
const markClean = () => { state.clean = snap(state.card); state.dirty = false; };
const isDirty = () => state.dirty && snap(state.card) !== state.clean;
function changed({ now = false, soon = false } = {}) {
  state.dirty = true; updateTitle(); saveDraft(); recordHistory();
  if (soon) { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = null; render(); }, 60); return; } // continuous input: keep frames coming
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { renderTimer = null; render(); }, now ? 0 : 350);
}
function updateTitle() {
  $('#docTitle').textContent = state.card.name || 'Untitled';
  // saved and unchanged / saved with changes / never saved (edited) / a new card nobody touched yet
  const [cls, text, tip] = state.id ? (isDirty() ? ['unsaved', 'Unsaved changes', 'Changes since the last save are not in the card library yet. Save (Ctrl+S) keeps them.']
    : ['saved', 'Saved', 'Everything is saved in the card library.'])
    : unsaved() ? ['unsaved', 'Not saved', 'This card is not in the card library yet. Save (Ctrl+S) adds it.'] : ['new', 'New card', 'A new card, not in the card library yet.'];
  const badge = $('#saveState');
  badge.className = `save-state ${cls}`; badge.textContent = text; badge.title = tip;
  $('#btnSave').classList.toggle('needs-save', cls === 'unsaved');
  $('#btnSave').title = cls === 'unsaved' ? `${text}: save to the card library (Ctrl+S)` : 'Save to the card library (Ctrl+S)';
  document.title = `${state.card.name || 'Untitled'} · Card Studio`;
}
// ---------- edit history ----------
// Steps of the card in the editor, in memory only: a different card in the editor (new, opened, imported from an image) starts over.
// Each step is the whole card (its JSON). Quick edits to the same field(s) merge into one step; going back to a step
// keeps the later ones (dimmed) to go forward to, until the next edit drops them.
const HISTORY_MAX = 200, HISTORY_MERGE_MS = 1500;
const editHistory = { owner: null, steps: [], at: 0 };
const FIELD_LABELS = { name: 'Name', mana: 'Mana cost', type: 'Type line', oracle: 'Rules text', flavor: 'Flavor text', pt: 'Power/toughness',
  template: 'Frame', rulesScale: 'Text size', tokenColor: 'Token color', tokenText: 'Token text', artId: 'Art', artName: 'Art', artInfo: 'Art',
  cropId: 'Art', artMode: 'Art fit', artScale: 'Art position', artOffsetX: 'Art position', artOffsetY: 'Art position', sourceId: 'Original card',
  sourceTemplate: 'Original card', footerOn: 'Collector info', holoStamp: 'Holo stamp', setSymbolId: 'Own symbol', setSymbolPreset: 'Own symbol',
  'footer.rarity': 'Rarity', 'footer.number': 'Collector number', 'footer.set': 'Set code', 'footer.language': 'Language',
  'footer.artist': 'Artist', 'footer.year': 'Year', 'footer.note': 'Note', 'footer.copyright': 'Copyright' };
const TEXT_FIELDS = new Set(['name', 'mana', 'type', 'oracle', 'flavor', 'pt', 'tokenText', 'footer.number', 'footer.set', 'footer.artist', 'footer.note', 'footer.copyright']);
function changedKeys(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]), out = [];
  for (const k of keys) {
    if (k === 'footer') { for (const f of new Set([...Object.keys(a.footer || {}), ...Object.keys(b.footer || {})])) if ((a.footer || {})[f] !== (b.footer || {})[f]) out.push(`footer.${f}`); }
    else if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(k);
  }
  return out;
}
function stepLabel(keys, card) {
  const labels = [...new Set(keys.map((k) => FIELD_LABELS[k] || 'Card'))];
  if (labels.length === 1 && keys.every((k) => TEXT_FIELDS.has(k)) && keys.length === 1) {
    const v = String(getPath(card, keys[0]) || '').replace(/\s+/g, ' ').trim();
    return v ? `${labels[0]}: ${v.length > 34 ? `${v.slice(0, 33)}…` : v}` : `${labels[0]} cleared`;
  }
  if (!labels.length) return 'Card';
  return labels.length > 3 ? `${labels.slice(0, 2).join(', ')} and ${labels.length - 2} more` : labels.join(', ');
}
/** Note the card's current state as a step (nothing when it matches the current step). */
function recordHistory() {
  const json = snap(state.card), now = Date.now();
  if (editHistory.owner !== state) { // another card in the editor: start over
    Object.assign(editHistory, { owner: state, at: 0, steps: [{ json, label: state.card.name ? `Opened “${state.card.name}”` : 'Opened', time: now }] });
    return updateHistoryUI();
  }
  const cur = editHistory.steps[editHistory.at];
  if (json === cur.json) return;
  const prev = editHistory.at > 0 ? editHistory.steps[editHistory.at - 1] : null;
  const keys = changedKeys(JSON.parse(prev ? prev.json : cur.json), state.card).sort().join();
  const merge = prev && editHistory.at === editHistory.steps.length - 1 && now - cur.time < HISTORY_MERGE_MS && keys === cur.keys;
  if (merge) Object.assign(cur, { json, time: now, label: stepLabel(cur.keys.split(','), state.card) });
  else {
    const k = changedKeys(JSON.parse(cur.json), state.card);
    editHistory.steps.splice(editHistory.at + 1);
    editHistory.steps.push({ json, keys: k.sort().join(), label: stepLabel(k, state.card), time: now });
    if (editHistory.steps.length > HISTORY_MAX) editHistory.steps.shift();
    editHistory.at = editHistory.steps.length - 1;
  }
  updateHistoryUI();
}
/** Put the card back as it was at step `i`. */
function goToStep(i) {
  const step = editHistory.steps[i];
  if (!step || i === editHistory.at) return;
  editHistory.at = i;
  state.card = JSON.parse(step.json);
  fillForm(); changed({ now: true });
  updateHistoryUI();
}
function updateHistoryUI() {
  const { steps, at } = editHistory;
  $('#btnHistory').disabled = steps.length < 2;
  const n = steps.length - 1; // edits since the card was opened
  if (n === 1) tips.hint('history', '#btnHistory', 'Every change is kept', 'Click here to see this card\'s edits and step back to any of them. Ctrl+Z works too, outside text fields.', { delay: 1200 });
  $('#historyCount').textContent = n > 99 ? '99+' : n;
  $('#historyCount').hidden = n < 1;
  $('#btnHistory').setAttribute('aria-label', n ? `Edit history, ${n} step${n === 1 ? '' : 's'}` : 'Edit history');
  // the step that is the card as last saved in the card library (only for a card that is in it)
  const saved = state.id && state.clean ? state.clean : null;
  $('#historyList').innerHTML = steps.map((s, i) => ({ s, i })).reverse().map(({ s, i }) => `
    <button type="button" class="menu-item history-item${i === at ? ' current' : ''}${i > at ? ' undone' : ''}" data-step="${i}"${i === at ? ' aria-current="step"' : ''}${s.json === saved ? ' title="This is the card as saved in the card library"' : ''}>
      <b>${esc(s.label)}</b>${s.json === saved ? '<em class="history-saved">Saved</em>' : ''}<span>${new Date(s.time).toLocaleTimeString()}</span></button>`).join('');
}
$('#historyList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-step]');
  if (b) goToStep(Number(b.dataset.step));
});
placeMenuUnder('#historyMenu', '#btnHistory');
placeMenuUnder('#ownSymbolMenu', '#btnOwnSymbol');
// Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z (or Ctrl+Y): step back / forward, except in a text field (it has its own undo)
window.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
  const k = e.key.toLowerCase(), back = k === 'z' && !e.shiftKey, fwd = (k === 'z' && e.shiftKey) || k === 'y';
  if (!back && !fwd) return;
  const t = e.target;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes(t.type))) return;
  if (document.querySelector('dialog[open]')) return; // a library or dialog is open: not the editor
  e.preventDefault();
  goToStep(editHistory.at + (back ? -1 : 1));
});

function setSeg(sel, value) {
  for (const b of document.querySelectorAll(`${sel} button`)) b.setAttribute('aria-checked', String(b.dataset.value === value));
}
$('#templateSeg').addEventListener('click', (e) => {
  let v = e.target.closest('button')?.dataset.value;
  if (v === 'token') v = isToken(state.card.template) ? state.card.template : tokenTemplate; // the token frame used last
  if (!v || v === state.card.template) return;
  setTemplate(v);
});
// token frames: Bordered / Full art / Borderless are three templates behind the one Token button
let tokenTemplate = 'token'; // the token frame used last (settings), for the Token button and Make token
function setTemplate(v) {
  const was = state.card.template;
  state.card.template = v;
  if (isToken(v) && v !== tokenTemplate) { tokenTemplate = v; saveSetting('tokenTemplate', v); }
  // printed tokens say so in the type line: add "Token" when switching to the token frame, drop it when leaving it
  const type = state.card.type || '';
  if (isToken(v) && !/^token\b/i.test(type)) state.card.type = `Token ${type}`.trim();
  if (isToken(was) && !isToken(v)) state.card.type = type.replace(/^token\s+/i, '');
  fillForm(); changed({ now: true });
}
$('#tokenFrame').addEventListener('change', (e) => setTemplate(e.target.value));
// ---------- tokens ----------
// The tokens the rules text creates ("create a 1/1 green Zesty Human creature token") get a button that starts that
// token as a card of its own: token frame, name, type, P/T, color and abilities filled in, set details copied.
let tokenTimer = null, tokenFound = [];
function scanTokens() {
  clearTimeout(tokenTimer);
  if (isToken(state.card.template)) { tokenFound = []; return renderTokenMake(); } // a token doesn't make tokens here
  tokenTimer = setTimeout(async () => {
    const text = state.card.oracle || '';
    if (!/\btokens?\b/i.test(text)) { tokenFound = []; return renderTokenMake(); }
    try { tokenFound = await (await api('/api/tokens/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })).json(); }
    catch { tokenFound = []; }
    renderTokenMake();
  }, 300);
}
const COLOR_NAME = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', M: 'multicolored', A: 'colorless', L: 'land' };
function renderTokenMake() {
  $('#tokenMake').hidden = !tokenFound.length;
  $('#tokenMake').innerHTML = tokenFound.map((t, i) => `<button type="button" class="btn small" data-token="${i}" title="Start a token card: ${esc(t.type)}${t.oracle ? ` · ${esc(t.oracle.replace(/\n/g, ' · '))}` : ''}">+ Make token: ${esc([t.pt, COLOR_NAME[t.tokenColor], t.name].filter(Boolean).join(' '))}</button>`).join('');
}
$('#tokenMake').addEventListener('click', async (e) => {
  const t = tokenFound[Number(e.target.closest('[data-token]')?.dataset.token)];
  if (!t) return;
  const from = state.card, source = from.name || 'the card';
  if (!(await confirmLeave('making the token'))) return;
  const keep = Object.fromEntries(['set', 'language', 'year', 'copyright'].map((k) => [k, from.footer?.[k] || '']));
  state = { id: null, warnings: [], renderNotes: [], dirty: false, card: { ...BLANK(), name: t.name, type: t.type, oracle: t.oracle, pt: t.pt,
    template: tokenTemplate, tokenText: '', tokenColor: t.tokenColor, footerOn: from.footerOn !== false, footer: { ...BLANK().footer, ...keep, rarity: 'C' },
    setSymbolPreset: from.setSymbolPreset || null, setSymbolId: from.setSymbolId || null } };
  markClean(); view = 'new';
  resetPreview(); fillForm(); showNotes(); saveDraft(); render();
  toast(`Token started from “${source}”. Add art and save it to keep it.`);
});

// ---------- symbol palettes ----------
// Under the mana cost and under the rules text: a short row of common symbols, and "All symbols" to show every one
// Card Conjurer draws, by group. A symbol is written as its code's inside: {W/U/P} → 'W/U/P', drawn from wup.svg.
const symFile = (s) => s.replaceAll('/', '').toLowerCase();
const symButton = (s, verb) => `<button type="button" data-code="{${s}}" title="${verb} {${s}}"><img src="/symbols/${symFile(s)}.svg" alt="{${s}}" loading="lazy"></button>`;
const MANA_GROUPS = [
  ['Colors', ['W', 'U', 'B', 'R', 'G', 'C', 'S']],
  ['Generic', ['X', 'Y', 'Z', ...Array.from({ length: 21 }, (_, i) => String(i)), 'inf']],
  ['Hybrid', ['W/U', 'U/B', 'B/R', 'R/G', 'G/W', 'W/B', 'U/R', 'B/G', 'R/W', 'G/U']],
  ['2 or color', ['2/W', '2/U', '2/B', '2/R', '2/G']],
  ['Colorless or color', ['C/W', 'C/U', 'C/B', 'C/R', 'C/G']],
  ['Phyrexian', ['P', 'W/P', 'U/P', 'B/P', 'R/P', 'G/P']],
  ['Hybrid Phyrexian', ['W/U/P', 'U/B/P', 'B/R/P', 'R/G/P', 'G/W/P', 'W/B/P', 'U/R/P', 'B/G/P', 'R/W/P', 'G/U/P']],
];
const RULES_GROUPS = [
  ['Tap and other', ['T', 'untap', 'E', 'chaos', 'planeswalker', 'tk'], 'dark'],
  ...MANA_GROUPS,
  ['Loyalty', ['+0', ...Array.from({ length: 9 }, (_, i) => `+${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `-${i + 1}`)], 'dark'],
];
/** Fill palette `el`: the `short` symbols, an All symbols toggle (and `extra` HTML), the `groups` below when shown. */
function buildPalette(el, { short, groups, verb, extra = '', target }) {
  el.innerHTML = `<div class="palette-row">${short.map((s) => symButton(s, verb)).join('')}
    <button type="button" class="palette-more" aria-expanded="false" title="Show every symbol"><span>All symbols</span><span>Fewer</span></button>${extra}</div>
    <div class="palette-all" hidden>${groups.map(([title, syms, dark]) => `<div class="palette-group${dark ? ' dark' : ''}"><span class="palette-group-title">${title}</span>${syms.map((s) => symButton(s, verb)).join('')}</div>`).join('')}</div>`;
  el.addEventListener('mousedown', (e) => e.preventDefault()); // keep the caret in the text field
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('palette-more')) {
      const open = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(open));
      b.title = open ? 'Show only the common symbols' : 'Show every symbol';
      el.querySelector('.palette-all').hidden = !open;
    } else if (b.dataset.code) insertCode(b.dataset.code, target());
  });
}
let lastTextField = form.elements.oracle;
for (const el of [form.elements.oracle, form.elements.flavor]) el.addEventListener('focus', () => (lastTextField = el));
/** Insert `code` at the caret of `el` (default: the text field last edited: rules or flavor). */
function insertCode(code, el = lastTextField) {
  const s = el.selectionStart ?? el.value.length, en = el.selectionEnd ?? s;
  el.value = el.value.slice(0, s) + code + el.value.slice(en);
  el.selectionStart = el.selectionEnd = s + code.length;
  el.focus();
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
// rules text: symbols go into the rules text; mana cost: into the mana cost
buildPalette($('#palette'), { verb: 'Insert', target: () => form.elements.oracle, groups: RULES_GROUPS,
  short: ['W', 'U', 'B', 'R', 'G', 'C', 'X', '1', '2', '3', 'T', 'untap', 'S', 'W/P', 'R/G'],
  extra: '<button type="button" class="palette-help" id="btnTextHelp" title="Every symbol and text code: italics, colors, alignment, bullets…">Text codes…</button>' });
buildPalette($('#manaPalette'), { verb: 'Add', target: () => form.elements.mana, groups: MANA_GROUPS,
  short: ['W', 'U', 'B', 'R', 'G', 'C', 'X', '1', '2', '3', '4', '5', '6', '7', 'W/P', 'R/G'] });
// Text codes reference (ui/text-help.js): click a code to insert it where the user was typing
const textHelpDlg = $('#textHelpDlg');
function openTextHelp() {
  if (!$('#textHelpBody').innerHTML) $('#textHelpBody').innerHTML = textHelpHtml();
  textHelpDlg.showModal();
}
// under the rules text / under the flavor text: the codes picked go into that field
$('#btnTextHelp').addEventListener('click', () => { lastTextField = form.elements.oracle; openTextHelp(); });
$('#btnFlavorTextHelp').addEventListener('click', () => { lastTextField = form.elements.flavor; openTextHelp(); });
$('#menuTextHelp').addEventListener('click', () => { $('#moreMenu').hidePopover(); openTextHelp(); });
$('#textHelpClose').addEventListener('click', () => textHelpDlg.close());
$('#textHelpCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(textHelpText()); toast('Copied all text codes'); }
  catch (e) { toast(`Could not copy: ${e.message}`); }
});
$('#textHelpBody').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-insert]');
  if (b) { const into = lastTextField; textHelpDlg.close(); insertCode(b.dataset.insert, into); return toast(`Inserted ${b.dataset.insert}`); } // closing returns focus to a field: pick the target first
  if (e.target.closest('[data-insert-example]')) {
    if (form.elements.oracle.value.trim() && !(await confirmModal({ title: 'Replace the rules text?', body: 'The example replaces what is in the rules text field now.', ok: 'Replace' }))) return;
    textHelpDlg.close();
    form.elements.oracle.value = TEXT_HELP_EXAMPLE;
    form.elements.oracle.dispatchEvent(new Event('input', { bubbles: true }));
    lastTextField = form.elements.oracle;
  }
});

// ---------- art ----------
function updateArtUI() {
  const c = state.card, info = c.artInfo;
  $('#artThumb').hidden = !c.artId; $('#artEmpty').hidden = !!c.artId;
  if (c.artId && !$('#artThumb').src.endsWith(`/api/file/${c.artId}`)) $('#artThumb').src = `/api/file/${c.artId}`;
  $('#btnArtRemove').hidden = !c.artId;
  $('#btnArtCrop').hidden = !c.cropId || c.artId === c.cropId;
  $('#artModeRow').hidden = !c.sourceId || !c.artId || c.artId === c.cropId;
  for (const r of form.querySelectorAll('input[name="artMode"]')) r.checked = r.value === c.artMode;
  $('#artAdjust').hidden = !c.artId;
  syncAdjustUI();
  $('#imgNew').classList.toggle('draggable', !!c.artId);
  let meta = '';
  if (c.artId && info) {
    const box = config.templates[c.template]?.artBox || [1, 1];
    const scale = Math.max(box[0] / info.width, box[1] / info.height) * (Number(c.artScale) || 1); // fit size × user zoom
    const fromCrop = c.artId === c.cropId;
    meta = `${fromCrop ? '<span class="badge">from original card</span>' : scale <= 1.05 ? '<span class="badge ok">print quality</span>' : '<span class="badge">low resolution</span>'}`
      + `${info.width}×${info.height}px${scale > 1.05 ? ` · shown at ${scale.toFixed(1)}× (art window ${box[0]}×${box[1]})` : ''}`;
    if (c.artName && !fromCrop) meta = `<b>${esc(c.artName)}</b><br>` + meta;
    if (fromCrop) meta += '<br>This is cut from the card image (it may include text). Choose the original art from the art library.';
  } else if (c.sourceId && !c.artId) {
    meta = '<span class="badge">no art</span>The original art for this card isn\'t in the art library yet. Add it there (or drop it here) and it is placed where it sits on the card.';
  }
  $('#artMeta').innerHTML = meta;
}
async function addToArtLibrary(file) {
  const res = await api(`/api/art?name=${encodeURIComponent(file.name || 'art.png')}`, { method: 'POST', body: file });
  return res.json();
}
function useArt(item) {
  Object.assign(state.card, { artId: item.id, artName: item.name, artInfo: { width: item.width, height: item.height }, ...NO_ADJUST });
  if (state.card.sourceId) state.card.artMode = 'match';
  updateArtUI(); changed({ now: true });
}
async function setArt(file) {
  try {
    status('<span class="spin"></span>Uploading art…');
    useArt(await addToArtLibrary(file));
  } catch (e) { status(''); toast(`Art upload failed: ${e.message}`, 'error'); }
}
const artZone = $('#artZone');
artZone.addEventListener('click', () => $('#fileArt').click());
artZone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileArt').click(); } });
$('#fileArt').addEventListener('change', (e) => { if (e.target.files[0]) setArt(e.target.files[0]); e.target.value = ''; });
for (const ev of ['dragenter', 'dragover']) artZone.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); artZone.classList.add('over'); });
for (const ev of ['dragleave', 'drop']) artZone.addEventListener(ev, () => artZone.classList.remove('over'));
artZone.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); hideDrop(); const f = e.dataTransfer.files[0]; if (f) setArt(f); });
$('#btnArtRemove').addEventListener('click', () => { Object.assign(state.card, { artId: null, artInfo: null, artName: '', ...NO_ADJUST }); updateArtUI(); changed({ now: true }); });
$('#btnArtCrop').addEventListener('click', () => {
  Object.assign(state.card, { artId: state.card.cropId, artInfo: state.card.cropInfo || null, artName: '', ...NO_ADJUST });
  updateArtUI(); changed({ now: true });
});
form.addEventListener('change', (e) => { if (e.target.name === 'artMode') { state.card.artMode = e.target.value; changed({ now: true }); } });

// ---------- art scale & offset ----------
const NO_ADJUST = { artScale: 1, artOffsetX: 0, artOffsetY: 0 };
const clampScale = (v) => Math.min(10, Math.max(0.1, v));
function syncAdjustUI() {
  const c = state.card, pct = Math.round((Number(c.artScale) || 1) * 100);
  if (document.activeElement !== $('#artScalePct')) $('#artScalePct').value = pct;
  $('#artScaleRange').value = Math.min(400, Math.max(25, pct));
  if (document.activeElement !== $('#artOffsetX')) $('#artOffsetX').value = Math.round(Number(c.artOffsetX) || 0);
  if (document.activeElement !== $('#artOffsetY')) $('#artOffsetY').value = Math.round(Number(c.artOffsetY) || 0);
}
function setAdjust(patch, opts) { Object.assign(state.card, patch); updateArtUI(); changed(opts); }
$('#artScaleRange').addEventListener('input', (e) => setAdjust({ artScale: e.target.value / 100 }, { soon: true }));
$('#artScalePct').addEventListener('input', (e) => { const v = parseFloat(e.target.value); if (v > 0) setAdjust({ artScale: clampScale(v / 100) }); });
$('#artOffsetX').addEventListener('input', (e) => setAdjust({ artOffsetX: parseFloat(e.target.value) || 0 }));
$('#artOffsetY').addEventListener('input', (e) => setAdjust({ artOffsetY: parseFloat(e.target.value) || 0 }));
$('#btnArtReset').addEventListener('click', () => setAdjust({ ...NO_ADJUST }, { now: true }));

// drag the art on the preview to move it; pinch / ctrl-or-cmd + wheel to zoom
const imgNew = $('#imgNew');
let drag = null;
imgNew.addEventListener('dragstart', (e) => e.preventDefault());
imgNew.addEventListener('pointerdown', (e) => {
  if (!state.card.artId || e.button !== 0) return;
  drag = { x: e.clientX, y: e.clientY, ox: Number(state.card.artOffsetX) || 0, oy: Number(state.card.artOffsetY) || 0, k: 2010 / imgNew.getBoundingClientRect().width };
  imgNew.setPointerCapture(e.pointerId); imgNew.classList.add('dragging');
});
imgNew.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.moved = true;
  setAdjust({ artOffsetX: Math.round(drag.ox + (e.clientX - drag.x) * drag.k), artOffsetY: Math.round(drag.oy + (e.clientY - drag.y) * drag.k) }, { soon: true });
});
const endDrag = () => { if (drag) { const { moved } = drag; drag = null; imgNew.classList.remove('dragging'); if (moved) changed({ now: true }); } }; // a click is not a drag
imgNew.addEventListener('pointerup', endDrag);
imgNew.addEventListener('pointercancel', endDrag);
imgNew.addEventListener('wheel', (e) => {
  if (!state.card.artId || !(e.ctrlKey || e.metaKey)) return; // plain wheel keeps scrolling the page
  e.preventDefault();
  setAdjust({ artScale: clampScale((Number(state.card.artScale) || 1) * Math.exp(-e.deltaY * 0.01)) }, { soon: true });
}, { passive: false });

// ---------- type line builder ----------
// The type line stays plain text on the card ("Legendary Creature — Zesty Human Scout"); the builder shows it as
// supertype and card type chips plus subtype tags, and writes the text back. Custom card types and subtypes are kept
// in the workspace settings so they are offered again.
const SUPERTYPES = ['Token', 'Legendary', 'Basic', 'Snow', 'World']; // printed tokens read "Token Legendary Creature — …"
const CARD_TYPES = ['Kindred', 'Artifact', 'Enchantment', 'Land', 'Creature', 'Battle', 'Planeswalker', 'Instant', 'Sorcery'];
const SUBTYPES = {
  Creature: ['Zesty', 'Human', 'Elf', 'Dwarf', 'Goblin', 'Vampire', 'Zombie', 'Spirit', 'Angel', 'Demon', 'Dragon', 'Beast', 'Cat', 'Dog', 'Bird',
    'Elemental', 'Giant', 'Merfolk', 'Faerie', 'Knight', 'Soldier', 'Warrior', 'Wizard', 'Cleric', 'Rogue', 'Shaman', 'Druid', 'Scout', 'Monk',
    'Pirate', 'Assassin', 'Advisor', 'Artificer', 'Bard', 'Berserker', 'Ninja', 'Samurai', 'Noble', 'Peasant', 'Citizen', 'Construct', 'Golem',
    'Horror', 'Insect', 'Plant', 'Fungus', 'Treefolk', 'Wolf', 'Bear', 'Snake', 'Spider', 'Rat', 'Ooze', 'Hydra', 'Sphinx', 'Phoenix', 'Unicorn'],
  Artifact: ['Equipment', 'Vehicle', 'Food', 'Treasure', 'Clue', 'Blood', 'Gold', 'Map'],
  Enchantment: ['Aura', 'Saga', 'Class', 'Case', 'Room', 'Curse', 'Shrine', 'Background', 'Role'],
  Land: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Desert', 'Gate', 'Cave', 'Town', 'Locus', 'Lair'],
  Instant: ['Adventure', 'Arcane', 'Lesson', 'Trap', 'Omen'], Sorcery: ['Adventure', 'Arcane', 'Lesson', 'Omen'],
  Planeswalker: [], Battle: ['Siege'], Kindred: [],
};
let customTypes = [], customSubs = [], usedSubs = [], typeAsText = false;
const typeEq = (a, b) => a.toLowerCase() === b.toLowerCase();
const canon = (word, list) => list.find((x) => typeEq(x, word));
/** "Legendary Creature — Zesty Human" → { supers, types, subs } (unknown words before the dash count as custom types). */
function parseTypeLine(text) {
  const [left, ...rest] = String(text || '').split(/\s+[—–-]\s+|\s*—\s*/);
  const right = rest.join(' ');
  const supers = [], types = [];
  for (const w of left.split(/\s+/).filter(Boolean)) {
    const s = canon(w, SUPERTYPES), t = canon(w, CARD_TYPES) || canon(w, customTypes);
    if (s) supers.push(s); else types.push(t || w);
  }
  return { supers, types, subs: right.split(/\s+/).filter(Boolean) };
}
function composeTypeLine({ supers, types, subs }) {
  const order = (arr, list) => [...arr].sort((a, b) => { const i = list.findIndex((x) => typeEq(x, a)), j = list.findIndex((x) => typeEq(x, b)); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j); });
  const left = [...order(supers, SUPERTYPES), ...order(types, CARD_TYPES)].join(' ');
  return subs.length ? `${left} — ${subs.join(' ')}`.trim() : left;
}
function setTypeLine(parts) {
  const el = $('#typeText');
  el.value = composeTypeLine(parts);
  el.dispatchEvent(new Event('input', { bubbles: true })); // the form's input handler stores it and re-renders
}
function updateTypeUI() {
  const p = parseTypeLine($('#typeText').value);
  $('#typeBuilder').hidden = typeAsText; $('#typeText').hidden = !typeAsText;
  $('#btnTypeText').textContent = typeAsText ? 'Use chips' : 'Edit as text';
  $('#btnTypeText').setAttribute('aria-pressed', String(typeAsText));
  const chip = (group, v, on, custom = false) => `<button type="button" class="tchip${on ? ' on' : ''}${custom ? ' custom' : ''}" data-group="${group}" data-v="${esc(v)}" aria-pressed="${on}">${esc(v)}${custom ? `<span class="x" data-forget="${esc(v)}" title="Remove from the list">×</span>` : ''}</button>`;
  $('#typeSupers').innerHTML = SUPERTYPES.map((s) => chip('super', s, p.supers.some((x) => typeEq(x, s)))).join('');
  const extra = p.types.filter((t) => !canon(t, CARD_TYPES) && !canon(t, customTypes)); // custom words on this card only
  $('#typeTypes').innerHTML = CARD_TYPES.map((t) => chip('type', t, p.types.some((x) => typeEq(x, t)))).join('')
    + [...customTypes, ...extra].map((t) => chip('type', t, p.types.some((x) => typeEq(x, t)), customTypes.includes(t))).join('')
    + '<button type="button" class="tchip add" id="btnTypeCustom" title="Add your own card type">+ Custom…</button>'
    + '<input class="tchip-input" id="typeCustomInput" placeholder="Card type" hidden aria-label="Custom card type">';
  $('#typeSubTags').innerHTML = p.subs.map((s, i) => `<span class="ttag">${esc(s)}<button type="button" data-sub="${i}" aria-label="Remove ${esc(s)}">×</button></span>`).join('');
  // suggestions: subtypes of the chosen card types first, then ones used on saved cards and your own
  const active = p.types.map((t) => canon(t, CARD_TYPES)).filter(Boolean);
  const pool = [...new Set([...(active.length ? active : ['Creature']).flatMap((t) => SUBTYPES[t] || []), ...customSubs, ...usedSubs])];
  subPool = pool.filter((s) => !p.subs.some((x) => typeEq(x, s)));
  subList.refresh();
  $('#typePreview').textContent = $('#typeText').value || 'No type yet';
  $('#typePreview').classList.toggle('empty', !$('#typeText').value);
}
$('#btnTypeText').addEventListener('click', () => { typeAsText = !typeAsText; updateTypeUI(); (typeAsText ? $('#typeText') : $('#typeSubInput')).focus(); });
$('#typeField').addEventListener('click', (e) => {
  const p = parseTypeLine($('#typeText').value);
  const forget = e.target.closest('[data-forget]');
  if (forget) { // drop a custom card type from the saved list (cards keep their text)
    e.stopPropagation(); customTypes = customTypes.filter((t) => t !== forget.dataset.forget); saveSetting('customCardTypes', customTypes); return updateTypeUI();
  }
  const sub = e.target.closest('[data-sub]');
  if (sub) { p.subs.splice(Number(sub.dataset.sub), 1); return setTypeLine(p); }
  if (e.target.closest('#btnTypeCustom')) { const inp = $('#typeCustomInput'); e.target.closest('#btnTypeCustom').hidden = true; inp.hidden = false; return inp.focus(); }
  const c = e.target.closest('.tchip[data-group]');
  if (!c) return;
  const list = c.dataset.group === 'super' ? p.supers : p.types, v = c.dataset.v, i = list.findIndex((x) => typeEq(x, v));
  if (i >= 0) list.splice(i, 1); else list.push(v);
  setTypeLine(p);
});
function addCustomType(v) {
  v = v.trim().replace(/\s+/g, ' ');
  if (!v) return updateTypeUI();
  v = v[0].toUpperCase() + v.slice(1);
  if (!canon(v, CARD_TYPES) && !canon(v, SUPERTYPES) && !canon(v, customTypes)) { customTypes = [...customTypes, v]; saveSetting('customCardTypes', customTypes); }
  const p = parseTypeLine($('#typeText').value);
  if (canon(v, SUPERTYPES)) { if (!p.supers.some((x) => typeEq(x, v))) p.supers.push(canon(v, SUPERTYPES)); }
  else if (!p.types.some((x) => typeEq(x, v))) p.types.push(canon(v, CARD_TYPES) || v);
  setTypeLine(p);
}
$('#typeField').addEventListener('keydown', (e) => {
  if (e.target.id === 'typeCustomInput') {
    if (e.key === 'Enter') { e.preventDefault(); addCustomType(e.target.value); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); updateTypeUI(); }
  } else if (e.target.id === 'typeSubInput' && !e.defaultPrevented) { // keys the suggestion list used are already handled
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addSubtype(e.target.value); }
    else if (e.key === 'Backspace' && !e.target.value) { const p = parseTypeLine($('#typeText').value); if (p.subs.length) { p.subs.pop(); setTypeLine(p); } }
  }
});
$('#typeField').addEventListener('focusout', (e) => { if (e.target.id === 'typeCustomInput') setTimeout(() => addCustomType(e.target.value), 0); });
function addSubtype(raw) {
  const words = raw.split(/[\s,]+/).filter(Boolean);
  $('#typeSubInput').value = '';
  if (!words.length) return;
  const p = parseTypeLine($('#typeText').value);
  const known = new Set(Object.values(SUBTYPES).flat().map((s) => s.toLowerCase()));
  for (let w of words) {
    w = w[0].toUpperCase() + w.slice(1);
    if (p.subs.some((x) => typeEq(x, w))) continue;
    p.subs.push(w);
    if (!known.has(w.toLowerCase()) && !customSubs.some((x) => typeEq(x, w))) customSubs = [...customSubs, w]; // remembered for next time
  }
  saveSetting('customSubtypes', customSubs);
  setTypeLine(p);
  $('#typeSubInput').focus();
}
// Subtype suggestions: the Studio's own list under the field (ui/suggest-list.js); Enter or a click adds one.
let subPool = [];
const subList = attachSuggestions($('#typeSubInput'), {
  values: () => subPool, onPick: (v) => addSubtype(v), anchor: $('#typeSubs'), menu: $('#typeSubMenu'),
  emptyText: (typed) => (typed ? `Enter adds “${typed}”` : 'No suggestions'),
});
$('#typeSubInput').addEventListener('blur', (e) => { if (e.target.value.trim()) addSubtype(e.target.value); });
$('#btnTypeSubList').addEventListener('mousedown', (e) => e.preventDefault());
$('#btnTypeSubList').addEventListener('click', () => subList.toggle());
/** Subtypes on saved cards, so a set's own creature types (Zesty…) are suggested. */
async function loadUsedSubtypes() {
  try {
    const cards = await (await api('/api/cards')).json();
    usedSubs = [...new Set(cards.flatMap((c) => parseTypeLine(c.type).subs))].sort();
  } catch { usedSubs = []; }
}

// ---------- Remembered values (GLOSSARY.md) ----------
// Set code, Language, Artist and Copyright suggest the values recent saves used (settings rememberedValues), in the
// editor, the bulk Edit dialog and the Table view. Each stays a free text box; picking a suggestion fills it like
// typing would. Set code and Language are upper case as you type.
let remembered = {}; // field → values, most recently used first
const REMEMBERED_FIELDS = ['set', 'language', 'artist', 'copyright'], CODE_FIELDS = ['set', 'language']; // as in src/domain/remembered-values.js
const rememberedLists = new Map(); // input → its list: every attached one, so an open one shows fresh values after a save
let rememberedTimer = null;
/** A card was saved or changed on the server: fetch the lists again (once for a burst of saves). */
function rememberedChanged() {
  clearTimeout(rememberedTimer);
  rememberedTimer = setTimeout(async () => {
    try { remembered = (await (await api('/api/settings')).json()).rememberedValues || {}; } catch { return; }
    rememberedLists.forEach((list) => list.refresh()); // refreshes only an open one
  }, 200);
}
/**
 * Suggest field `k`'s Remembered values in `input`. `onPick(value)` runs after the value is put in the field (default:
 * fire its input event, as typing would); the list closes after it. Set code and Language are upper-cased as you type
 * (listen to `input` after this to see the upper case).
 */
function suggestRemembered(input, k, onPick = () => input.dispatchEvent(new Event('input', { bubbles: true }))) {
  if (CODE_FIELDS.includes(k)) input.addEventListener('input', () => {
    const { selectionStart, selectionEnd } = input, upper = input.value.toUpperCase();
    if (upper !== input.value) { input.value = upper; input.setSelectionRange(selectionStart, selectionEnd); }
  });
  const list = attachSuggestions(input, {
    values: () => remembered[k] || [], image: k === 'set' ? (v) => setIconUrl(v) : null, label: `Remembered ${FIELD_LABELS[`footer.${k}`]} values`,
    emptyText: (typed) => (typed ? 'No remembered values match' : 'No remembered values yet'),
    onPick: (v) => { input.value = v; onPick(v); list.close(); }, // closed last: an input event reopens it
  });
  for (const el of rememberedLists.keys()) if (!el.isConnected) rememberedLists.delete(el); // removed table rows
  rememberedLists.set(input, list);
  return list;
}
// the editor: before the form's handler, which stores the value
for (const k of REMEMBERED_FIELDS) suggestRemembered(form.querySelector(`input[name="footer.${k}"]`), k);

// ---------- footer / set symbol ----------
// Set symbols (set-symbols/ on the server, grouped in Themes): a card keeps its own choice and is drawn in its own
// rarity's variant. A Set's Assigned symbol overrides every card of the Set (the card symbol rule, card-symbol.js).
let symbolLib = [];
let defaultSymbol = null; // Set symbol id used by cards set to "Use default" (settings.json defaultSetSymbol); null = the star
let assignedSymbols = {}; // Set code → Set symbol id: the Sets' Assigned symbols (settings.json assignedSymbols)
const RARITY_VARIANT = { C: 'common', U: 'uncommon', R: 'rare', M: 'mythic', S: 'special' };
const loadSymbols = async () => { try { symbolLib = await (await api('/api/set-symbols')).json(); } catch { symbolLib = []; } refreshSetSymbols(); updateFooterUI(); };
const starUrl = (rarity) => `/api/default-set-symbol/${rarity || 'C'}`; // the default four-pointed star
const symbolDesign = (id) => symbolLib.find((d) => d.id === id);
const presetUrl = (id, rarity) => { const d = symbolDesign(id), v = RARITY_VARIANT[rarity || 'C']; return d ? d.variants[v] || (v === 'special' && d.variants.mythic) || Object.values(d.variants)[0] : null; }; // no special: mythic
/** The card symbol rule with the Studio's settings: which symbol `card` shows (see card-symbol.js). */
const shownSymbol = (card) => cardSymbol(card, { assigned: assignedSymbols, defaultSymbol, exists: (id) => !!symbolDesign(id) });
/** The Set symbol assigned to Set `code` (one that still exists), or null. */
const assignedTo = (code) => { const k = setKey(code), id = k && assignedSymbols[k]; return id && symbolDesign(id) ? symbolDesign(id) : null; };
/** A Set's icon: its Assigned symbol in the rare variant, or null (no icon) when it has none. */
const setIconUrl = (code) => { const d = assignedTo(code); return d ? presetUrl(d.id, 'R') : null; };
/** Thumbnail URL and label for a card's own set symbol choice ({preset, id}) at a rarity. */
function symbolView({ preset, id }, rarity) {
  if (preset && symbolDesign(preset)) return { url: presetUrl(preset, rarity), label: symbolDesign(preset).title };
  if (id && !preset) return { url: `/api/file/${id}`, label: 'Uploaded image' };
  const d = defaultSymbol && symbolDesign(defaultSymbol); // the default (also for a symbol whose Theme was deleted)
  return d ? { url: presetUrl(defaultSymbol, rarity), label: `Default: ${d.title}` } : { url: starUrl(rarity), label: 'Default: star (colored by rarity)' };
}
const defaultTitle = () => (defaultSymbol && symbolDesign(defaultSymbol)?.title) || 'Star (colored by rarity)';
/** Make Set symbol `id` (null = the star) the default symbol; cards set to "Use default" follow it. */
async function setDefaultSymbol(id) {
  defaultSymbol = id || null;
  await saveSetting('defaultSetSymbol', defaultSymbol);
  updateFooterUI(); render(); refreshSetSymbols();
  toast(`Default symbol: ${defaultTitle()}`);
  checkOldSymbols();
}
/** Assign Set symbol `id` to Set `code`, or remove its assignment (id null). Cards keep their own choice. */
async function assignSymbol(code, id) {
  const set = setKey(code);
  if (!set) return;
  const next = { ...assignedSymbols };
  if (id) next[set] = id; else delete next[set];
  assignedSymbols = next;
  await saveSetting('assignedSymbols', Object.keys(next).length ? next : null);
  updateFooterUI(); refreshSetSymbols();
  if (setKey(setCode(state.card)) === set) render();
  toast(id ? `Every card of set ${set} now shows ${symbolDesign(id)?.title || 'this symbol'}` : `Set ${set} has no assigned symbol: its cards show their own symbols again`);
  checkOldSymbols();
}
/** Open the picker for Set `set`'s Assigned symbol, and assign, change or remove it. */
async function changeAssignment(set) {
  set = setKey(set);
  if (!set) return;
  const id = await pickSymbol(assignedSymbols[set] || '', { mode: 'set', set });
  refreshSetSymbols(); updateFooterUI(); // also after Cancel: the picker can delete a Theme
  if (id !== undefined) await assignSymbol(set, id || null);
}
/** Open the picker for the Default symbol (Settings menu), and change it. */
async function changeDefaultSymbol() {
  const id = await pickSymbol(defaultSymbol || '', { mode: 'default' });
  refreshSetSymbols(); updateFooterUI();
  if (id !== undefined && (id || null) !== defaultSymbol) await setDefaultSymbol(id || null);
}
const setSymbolTitle = (set, d, noSetTitle = 'Type a Set code first: then you can assign a Set symbol to the set') => !set ? noSetTitle
  : d ? `Set ${set}'s assigned symbol: ${d.title}. Every card of the set shows it. Click to change or remove it.`
  : `Assign a Set symbol to set ${set}: every card of the set shows it, tokens included`;
/** A Set symbol slot, inside a Set code box (the editor, bulk Edit) or the Card library's Set box: the Assigned symbol
 *  of Set `code` in its rare variant, or an empty slot (dashed outline). Disabled without a code; `noSetTitle` is then
 *  its tooltip. A click on it calls changeAssignment(code). */
function showSetSlot(b, code, noSetTitle) {
  const set = setKey(code), d = assignedTo(set), img = b.querySelector('img');
  img.classList.toggle('off', !d);
  if (d) img.src = presetUrl(d.id, 'R');
  b.classList.toggle('empty', !d);
  b.disabled = !set;
  b.title = setSymbolTitle(set, d, noSetTitle);
  b.setAttribute('aria-label', d ? `Set symbol: ${d.title}` : 'Set symbol: none');
}
/** What card `c`'s Own symbol control shows (the editor, the Table): its own choice, in its rarity, also while its Set
 *  has an Assigned symbol (the Set symbol slot beside it shows that one). The choice can only be changed while the Set
 *  has none (GLOSSARY.md: Assigned symbol): the control dims and the menu's items lock, under a note. */
function ownSymbolView(c) {
  const shown = shownSymbol({ ...c, footerOn: true }), locked = !!shown.assignedTo;
  const v = symbolView({ preset: c.setSymbolPreset, id: c.setSymbolId }, c.footer?.rarity), instead = `set ${shown.assignedTo}'s Assigned symbol is shown instead`;
  return { url: v.url, label: v.label, locked,
    title: locked ? `Locked: ${instead}. This card's Own symbol: ${v.label}` : `This card's Own symbol: shown when its Set has no Assigned symbol. Now: ${v.label}`,
    note: locked ? `${instead[0].toUpperCase()}${instead.slice(1)}. Click the symbol beside the Set code to change it. This card's Own symbol (${v.label}) comes back when it's removed.` : '',
    canDefault: !!(c.setSymbolPreset || c.setSymbolId), defaultLine: `Show the Default symbol (now: ${defaultTitle()})` };
}
function updateFooterUI() {
  const c = state.card;
  $('#footerFields').classList.toggle('disabled', !c.footerOn);
  if (/^[RM]$/.test(c.footer?.rarity || '') && c.footerOn !== false) tips.hint('holo-stamp', '#holoStampField', 'Holo stamp', 'Rare and mythic cards get a foil stamp under the text box: blank, with the foil design, or none.');
  $('#holoStampField').classList.toggle('off', !/^[RM]$/.test(c.footer?.rarity || '')); // only rare and mythic cards have the stamp; its place stays, so the fields don't jump
  const own = ownSymbolView(c), locked = own.locked;
  editorOwnSymbol.show(own);
  if (locked) {
    tips.hint('assigned-symbol', '#btnSetSymbol', 'Assigned symbol', `Every card of set ${esc(setCode(c))} shows this symbol. Click it to change or remove it for the whole set.`);
  }
  showSetSlot($('#btnSetSymbol'), $('#fieldSet').value);
  // not while the code is being typed: a tip takes the focus. The field's change event (on leaving it) shows it then.
  const set = setKey($('#fieldSet').value);
  if (set && !locked && c.footerOn !== false && document.activeElement !== $('#fieldSet')) tips.hint('set-slot', '#btnSetSymbol', 'Set symbol', `Click here to give every card of set ${esc(set)} the same symbol. Your card's Own symbol beside it is for this card only.`);
  $('#menuDefaultSymbolNote').textContent = `Now: ${defaultTitle()}. Shown by every card set to “Use default” whose set has no assigned symbol`;
}
// the picker: resolves to a Set symbol id, '' (a card: "Use default"; a Set: remove its assignment; the Default symbol:
// the star), or undefined when cancelled. Its mode says what it changes: 'card' (the card's own symbol, or several
// cards' in Bulk Edit), 'set' (a Set's Assigned symbol) or 'default' (the Default symbol: only there ☆ Default buttons)
const symDlg = $('#symDlg');
const variantImgs = (d) => Object.entries(d.variants).filter(([v]) => v !== 'special').map( // the picker shows common…mythic
  ([v, u]) => `<img src="${u}" alt="${v}" title="${v}">`).join('');
let symMode = { mode: 'card', set: '' }; // what the open picker changes
function renderSymGrid(current) {
  const themes = [...new Map(symbolLib.map((d) => [d.set, d])).values()]; // first symbol of each Theme: its title, custom flag
  const { mode, set } = symMode;
  const tile = (id, title, imgs, idea = '', canDefault = mode === 'default') => `<div class="sym-cell"><button type="button" class="sym-opt${id === (current || '') ? ' current' : ''}" data-id="${esc(id)}" title="${esc(idea)}">
    <span class="sym-vars">${imgs}</span><span class="sym-title">${esc(title)}</span></button>${id || !canDefault ? `<button type="button" class="sym-dl" data-dl="${esc(id || (symbolDesign(defaultSymbol) ? defaultSymbol : 'star'))}" aria-label="Download ${esc(id ? title : defaultTitle())}" title="Download ${id ? 'this Set symbol' : 'the default symbol'} (all rarities, as a ZIP)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : ''}${canDefault ? `<button type="button" class="sym-def${id === defaultSymbol ? ' on' : ''}" data-default="${esc(id)}" title="${id === defaultSymbol ? 'This is the default symbol' : 'Make this the default symbol (for every card set to “Use default”)'}">${id === defaultSymbol ? '★' : '☆'} Default</button>` : ''}</div>`;
  const def = defaultSymbol && symbolDesign(defaultSymbol);
  $('#symDefaultName').textContent = defaultTitle();
  $('#symDefaultReset').hidden = !defaultSymbol;
  const stars = ['C', 'U', 'R', 'M'].map((r) => `<img src="${starUrl(r)}" alt="">`).join('');
  const first = mode === 'set'
    ? (current ? tile('', 'Remove assignment', '<span class="sym-none">No assigned symbol</span>', `Set ${set}'s cards show their own symbols, or the default symbol (now: ${defaultTitle()})`, false) : '')
    : mode === 'default' ? tile('', 'Star', stars, 'The built-in four-pointed star, colored by rarity')
    : tile('', 'Use default', def ? variantImgs(def) : stars, `Follows the default symbol (now: ${defaultTitle()})`, false);
  $('#symGrid').innerHTML = first
    + themes.map((t) => `<h3 class="sym-set">${esc(t.setTitle)}${t.custom ? ` <span class="muted">· uploaded</span>` : ''} <button type="button" class="link-btn" data-dl-set="${esc(t.set)}" title="Every Set symbol of this Theme in all rarities, as a ZIP (it can be uploaded again)">Download theme</button>${t.custom ? `<button type="button" class="link-btn danger" data-del-set="${esc(t.set)}" data-title="${esc(t.setTitle)}">Delete theme</button>` : ''}</h3>`
      + symbolLib.filter((d) => d.set === t.set).map((d) => tile(d.id, d.title, variantImgs(d), d.idea)).join('')).join('')
    + (symbolLib.length ? '' : '<p class="lib-empty">No Set symbols yet. Use <b>Upload theme</b> to add your own.</p>');
}
/** Delete uploaded Theme `set` (title shown), after a confirmation naming the Sets that have one of its symbols assigned. */
async function deleteTheme(set, title) {
  let cards = libCards;
  try { if (!cards.length) cards = await (await api('/api/cards')).json(); } catch {}
  const sets = Object.keys(assignedSymbols).filter((code) => assignedSymbols[code].split('/')[0] === set).sort();
  const counts = sets.map((code) => `<li>Set ${esc(code)}: ${plural(cards.filter((c) => setKey(setCode(c)) === code).length, 'card')}</li>`).join('');
  const ok = await confirmModal({ title: `Delete the theme “${title}”?`,
    body: `<p>Its Set symbols are removed from the Studio. Cards that chose one of them show the default symbol instead. This can't be undone.</p>`
      + (sets.length ? `<p>${sets.length === 1 ? 'This set has' : 'These sets have'} one of its symbols assigned. The ${sets.length === 1 ? 'assignment is' : 'assignments are'} removed, so ${sets.length === 1 ? 'its' : 'their'} cards show their own symbols again:</p><ul>${counts}</ul>` : '') });
  if (!ok) return false;
  let r;
  try { r = await (await api(`/api/set-symbols/${encodeURIComponent(set)}`, { method: 'DELETE' })).json(); } catch (err) { toast(`Couldn't delete the theme: ${err.message}`, 'error'); return false; }
  if (r.unassigned?.length) assignedSymbols = Object.fromEntries(Object.entries(assignedSymbols).filter(([code]) => !r.unassigned.includes(code)));
  await loadSymbols(); updateFooterUI(); render();
  toast(`Deleted the theme “${title}”`);
  checkOldSymbols();
  return true;
}
/** Pick a Set symbol: mode 'card' (title: "Own symbol of this card", or of `cards` cards), 'set' (Set `set`'s Assigned
 *  symbol) or 'default' (the Default symbol). */
async function pickSymbol(current, { mode = 'card', set = '', cards = 1 } = {}) {
  if (!symbolLib.length) await loadSymbols();
  symMode = { mode, set: setKey(set) };
  renderSymGrid(current);
  $('#symTitle').textContent = mode === 'set' ? `Symbol for set ${symMode.set}` : mode === 'default' ? 'Default symbol'
    : cards > 1 ? `Own symbol of ${cards} cards` : 'Own symbol of this card';
  $('.sym-default-line').hidden = mode !== 'default';
  $('#symUpload').hidden = true;
  symDlg.showModal();
  tips.hint('symbol-picker', '#symGrid .sym-opt', 'Set symbols', 'Each card shows the Set symbol in its own rarity color. Hover one to download it; <b>Upload theme</b> adds your own.');
  ($('#symGrid .sym-opt.current') || $('#symGrid .sym-opt'))?.focus();
  return new Promise((resolve) => {
    const done = (v) => { symDlg.close(); cleanup(); resolve(v); };
    const click = async (e) => {
      const dl = e.target.closest('[data-dl], [data-dl-set]'); // download a Set symbol or a whole Theme as a ZIP
      if (dl) {
        if (dl.dataset.dl === 'star') return saveAs('/api/default-set-symbol-zip'); // the built-in star
        const [set, design] = (dl.dataset.dl || dl.dataset.dlSet).split('/');
        return saveAs(`/api/set-symbols-zip/${encodeURIComponent(set)}${design ? `?design=${encodeURIComponent(design)}` : ''}`);
      }
      const def = e.target.closest('[data-default]');
      if (def) { await setDefaultSymbol(def.dataset.default); current = defaultSymbol || ''; return renderSymGrid(current); }
      const del = e.target.closest('[data-del-set]');
      if (del) { if (await deleteTheme(del.dataset.delSet, del.dataset.title)) renderSymGrid(current); return; }
      const b = e.target.closest('.sym-opt');
      if (b) done(b.dataset.id);
    };
    const cancel = () => done(undefined), esc_ = (e) => { e.preventDefault(); done(undefined); };
    const cleanup = () => { $('#symGrid').removeEventListener('click', click); $('#symCancel').removeEventListener('click', cancel); symDlg.removeEventListener('cancel', esc_); };
    $('#symGrid').addEventListener('click', click); $('#symCancel').addEventListener('click', cancel); symDlg.addEventListener('cancel', esc_);
  });
}
// the card's Own symbol: Choose / Upload / Use default in the control's menu
const editorOwnSymbol = ownSymbolControl($('#ownSymbolField'), {
  async choose() {
    const id = await pickSymbol(state.card.setSymbolPreset);
    if (id === undefined) return;
    Object.assign(state.card, { setSymbolPreset: id || null, setSymbolId: null });
    if (id) state.card.footerOn = true;
    fillForm(); changed({ now: true });
  },
  async upload(f) {
    try { Object.assign(state.card, { setSymbolId: (await upload(f)).id, setSymbolPreset: null }); updateFooterUI(); changed({ now: true }); }
    catch (err) { toast(`Symbol upload failed: ${err.message}`, 'error'); }
  },
  useDefault() { Object.assign(state.card, { setSymbolId: null, setSymbolPreset: null }); updateFooterUI(); changed({ now: true }); },
});
// the Set symbol slot inside the Set code box: the Assigned symbol of the code typed (saved cards or not); it follows the
// code as it is typed (the form's input handler calls updateFooterUI), and so does the card's Own symbol control
$('#btnSetSymbol').addEventListener('click', () => changeAssignment($('#fieldSet').value));
$('#fieldSet').addEventListener('change', () => updateFooterUI()); // the slot's first-time tip, held back while typing
$('#symDefaultReset').addEventListener('click', async () => { await setDefaultSymbol(null); renderSymGrid(''); });
$('#menuDefaultSymbol').addEventListener('click', () => { $('#moreMenu').hidePopover(); changeDefaultSymbol(); });
// Upload a whole Theme: several images (<design>-<rarity>.svg|png|webp|jpg) or a ZIP, into a Theme named in the dialog
$('#symUploadToggle').addEventListener('click', () => { const box = $('#symUpload'); box.hidden = !box.hidden; if (!box.hidden) $('#symSetName').focus(); });
$('#symSetFiles').addEventListener('click', () => {
  if (!$('#symSetName').value.trim()) { $('#symSetName').focus(); return toast('Give the theme a name first', 'error'); }
  $('#fileSymbolSet').click();
});
$('#fileSymbolSet').addEventListener('change', async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  const name = $('#symSetName').value.trim();
  if (!files.length || !name) return;
  const btn = $('#symSetFiles'); btn.disabled = true;
  const designs = new Set(), skipped = [], failed = [];
  let setTitle = name;
  for (const [i, f] of files.entries()) {
    btn.textContent = `Uploading ${i + 1} of ${files.length}…`;
    try {
      const r = await (await api(`/api/set-symbols/upload?set=${encodeURIComponent(name)}&name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f })).json();
      r.designs.forEach((d) => designs.add(d)); skipped.push(...r.skipped); setTitle = r.setTitle;
    } catch (err) { failed.push(`${f.name}: ${err.message}`); }
  }
  btn.disabled = false; btn.textContent = 'Choose images or ZIP';
  await loadSymbols(); renderSymGrid(state.card.setSymbolPreset);
  if (designs.size) { $('#symUpload').hidden = true; $('#symSetName').value = ''; }
  const extra = [skipped.length && `${skipped.length} file(s) skipped (not an image)`, failed.length && failed[0]].filter(Boolean).join(' · ');
  toast(designs.size ? `Added ${plural(designs.size, 'Set symbol')} to “${setTitle}”${extra ? ` · ${extra}` : ''}` : `Nothing added${extra ? `: ${extra}` : ''}`, designs.size && !failed.length ? '' : 'error');
});

// ---------- original card (opened from an image) ----------
function updateSourceUI() {
  const has = !!state.card.sourceId;
  $('#viewSeg').hidden = !has; $('#btnUnlink').hidden = !has;
  if (has) tips.hint('compare', '#viewSeg', 'Compare with the original', 'Switch between the new card, both side by side, and the original image. <b>Unlink from original</b> keeps only the new card.');
  if (!has) view = 'new';
  if (has) $('#imgOriginal').src = `/api/file/${state.card.sourceId}`;
  setSeg('#viewSeg', view);
  $('#figOriginal').hidden = !has || view === 'new';
  $('#figNew').hidden = has && view === 'original';
  $('#cards').classList.toggle('split', has && view === 'split');
  $('#capNew').textContent = has ? 'Re-rendered' : 'Preview';
}
$('#viewSeg').addEventListener('click', (e) => { const v = e.target.closest('button')?.dataset.value; if (v) { view = v; updateSourceUI(); } });
// Unlink: the card stops using its original card image (side-by-side view, matched art placement, art crop) and is
// saved as a card of its own. The art stays exactly where it is.
$('#btnUnlink').addEventListener('click', async () => {
  const fromCrop = state.card.artId && state.card.artId === state.card.cropId;
  const ok = await confirmModal({
    title: 'Unlink from the original card?',
    body: `The original card image is no longer shown or used. The new card keeps its text and its art exactly where it is; any edges filled from the original become part of the art.${fromCrop ? ' The art cut from the original card stays as the art.' : ''} Save afterwards to keep it this way.`,
    ok: 'Unlink',
  });
  if (!ok) return;
  try {
    const { cropInfo, artInfo, ...card } = state.card;
    const r = await (await api('/api/cards/unlink', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ card }) })).json();
    state.card = { ...BLANK(), ...r.card, artInfo: r.card.artInfo || artInfo, footer: { ...BLANK().footer, ...r.card.footer } };
    state.warnings = []; state.artNote = '';
    view = 'new';
    fillForm(); showNotes(); changed({ now: true });
    toast(r.notes?.[0] || 'Unlinked from the original card. Save to keep it.');
  } catch (err) { toast(`Couldn't unlink: ${err.message}`, 'error'); }
});

// ---------- render ----------
function showNotes() {
  const items = [...(state.artNote ? [{ text: state.artNote, kind: state.card.artId && state.card.artId !== state.card.cropId ? 'info' : '' }] : []),
    ...state.warnings.map((w) => ({ text: `Text recognition: ${w}`, kind: '' })), ...(state.renderNotes || []).map((t) => ({ text: t, kind: 'info' }))];
  $('#notes').innerHTML = items.map((n) => `<li class="${n.kind}">${esc(n.text)}</li>`).join('');
}
// Pause: edits are kept but the preview isn't re-rendered until resumed (Save and Download PNG still use the latest card).
let previewPaused = false, renderPending = false;
function updatePauseUI() {
  const b = $('#btnPause');
  b.classList.toggle('paused', previewPaused);
  b.setAttribute('aria-pressed', String(previewPaused));
  b.setAttribute('aria-label', previewPaused ? 'Resume live preview' : 'Pause live preview');
  b.title = previewPaused ? 'Resume the live preview' : 'Pause the live preview (changes are kept and shown when you resume)';
  $('#imgNew').classList.toggle('stale', previewPaused && renderPending);
  $('#pausedOverlay').hidden = !previewPaused;
  $('#pausedNote').textContent = renderPending ? 'The card has changed since this preview. Changes are shown when you resume.' : 'Edits won\'t re-render the card until you resume.';
  if (previewPaused) status(renderPending ? 'Preview paused · changes not shown yet' : 'Preview paused');
}
$('#btnResume').addEventListener('click', () => $('#btnPause').click());
$('#btnPause').addEventListener('click', () => {
  previewPaused = !previewPaused;
  if (!previewPaused && renderPending) { renderPending = false; updatePauseUI(); render(); } else updatePauseUI();
  if (!previewPaused && !rendering) status('');
});
// The editor got another card: the preview must not show the previous one meanwhile. A saved card shows its stored image
// until the fresh render arrives; other cards a blank card. Renders still running for the previous card are dropped.
let previewGen = 0, previewPlaceholder = null; // 'saved' | 'blank' while the preview isn't this card's render yet
let overlayTimer = 0;
/** The spinner over the preview: at once over a placeholder (it may differ from the render), else only for slow renders. */
function showRenderOverlay(on) {
  clearTimeout(overlayTimer);
  const el = $('#renderOverlay');
  if (!on) { el.hidden = true; return; }
  $('#renderOverlayText').textContent = previewPlaceholder === 'saved' ? 'Rendering the preview…'
    : previewPlaceholder === 'blank' ? 'Rendering the preview…' : 'Rendering…';
  if (previewPlaceholder) el.hidden = false;
  else overlayTimer = setTimeout(() => { el.hidden = false; }, 250);
}
const BLANK_PREVIEW = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2010 2814"><rect width="2010" height="2814" rx="72" fill="#26272e"/></svg>')}`;
function resetPreview(src = BLANK_PREVIEW) {
  previewGen++; previewPlaceholder = src === BLANK_PREVIEW ? 'blank' : 'saved';
  const img = $('#imgNew'), old = img.src;
  img.src = src; img.classList.add('stale');
  if (old.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(old), 1000);
  lastPng = null; // Download PNG waits for this card's render
}
async function render({ force = false } = {}) {
  if (previewPaused && !force) { renderPending = true; return updatePauseUI(); }
  renderPending = false;
  // one request in flight; changes made meanwhile trigger exactly one follow-up render with the latest state
  if (rendering) { renderAgain = true; return; }
  rendering = true;
  $('#imgNew').classList.add('stale'); showRenderOverlay(true);
  status('<span class="spin"></span>Rendering…');
  try {
    const { cropInfo, artInfo, ...card } = state.card, forId = state.id, sent = snap(state.card), gen = previewGen;
    const res = await api('/api/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ card }) });
    const blob = await res.blob();
    if (gen !== previewGen) return; // rendered for the card the editor had before: the follow-up render shows this one
    lastPng = blob; previewPlaceholder = null;
    const old = $('#imgNew').src;
    $('#imgNew').src = URL.createObjectURL(blob);
    if (old.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(old), 1000);
    state.renderNotes = JSON.parse(decodeURIComponent(res.headers.get('X-Render-Notes') || '%5B%5D'));
    showNotes();
    status(`Rendered in ${res.headers.get('X-Render-Ms')} ms${previewPaused ? ' · preview paused' : ''}`);
    if (state.oldRender && forId === state.id && sent === state.clean) storeOldRender(forId, blob); // the saved card, as saved
  } catch (e) {
    status(esc(`Render failed: ${e.message}`), 'error');
  } finally {
    rendering = false;
    if (renderAgain) { renderAgain = false; render(); } else { $('#imgNew').classList.remove('stale'); showRenderOverlay(false); }
  }
}

// ---------- open a card image (extract text) ----------
const pairedNote = (art) => `Paired with “${art.name}” from the art library (placed exactly where it sits on the card, ${Math.round(art.score * 100)}% match).`;
/** /api/extract response -> editor card + note about the art pairing */
function cardFromExtract(r) {
  const base = BLANK();
  const cropInfo = { width: r.crop.width, height: r.crop.height };
  const art = r.art ? { artName: r.art.name, artInfo: { width: r.art.width, height: r.art.height } } : { artInfo: null };
  const artNote = r.art ? pairedNote(r.art)
    : r.librarySize ? `None of the ${r.librarySize} images in the art library matches this card. Add its original art to the art library.`
    : 'The art library is empty. Add the original art there to pair it with this card.';
  return { card: { ...base, ...r.card, footer: { ...base.footer, ...r.card.footer }, ...art, cropInfo }, artNote };
}
const extract = async (id) => (await api('/api/extract', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })).json();
async function openCardImage(file) {
  if (!config.ocr) return toast('Text recognition is not available (OCR helper not built).', 'error');
  if (!(await confirmLeave('opening the card image'))) return;
  try {
    status('<span class="spin"></span>Uploading card…');
    const up = await upload(file);
    status('<span class="spin"></span>Reading card text…');
    const r = await extract(up.id);
    const { card, artNote } = cardFromExtract(r);
    state = { id: null, dirty: false, warnings: r.warnings, renderNotes: [], artNote, card }; markClean();
    view = 'split'; resetPreview();
    fillForm(); showNotes(); saveDraft();
    toast(`Read “${state.card.name || 'card'}” in ${(r.ms / 1000).toFixed(1)} s${r.art ? ' and paired its art' : ''}${r.warnings.length ? ` — ${r.warnings.length} warning(s)` : ''}`);
    render();
  } catch (e) { status(''); toast(`Couldn't open the card: ${e.message}`, 'error'); }
}
$('#btnOpen').addEventListener('click', () => $('#fileCard').click());
const openFiles = (files) => { files = [...files]; if (files.length > 1) addBatchFiles(files); else if (files[0]) openCardImage(files[0]); };
$('#fileCard').addEventListener('change', (e) => { openFiles(e.target.files); e.target.value = ''; });
// drop card images on the button: always the batch (even one image), unlike the preview, where one opens in the editor
const btnOpen = $('#btnOpen');
const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
for (const ev of ['dragenter', 'dragover']) btnOpen.addEventListener(ev, (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; btnOpen.classList.add('drop-over'); });
btnOpen.addEventListener('dragleave', () => btnOpen.classList.remove('drop-over'));
btnOpen.addEventListener('drop', (e) => { e.preventDefault(); btnOpen.classList.remove('drop-over'); if (e.dataTransfer.files.length) addBatchFiles(e.dataTransfer.files); });

// drop a card image anywhere on the preview
const stage = $('#stage');
let dragDepth = 0;
const hideDrop = () => { dragDepth = 0; stage.classList.remove('dragging'); };
stage.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { dragDepth++; stage.classList.add('dragging'); } });
stage.addEventListener('dragleave', () => { if (--dragDepth <= 0) hideDrop(); });
stage.addEventListener('dragover', (e) => e.preventDefault());
stage.addEventListener('drop', (e) => { e.preventDefault(); hideDrop(); openFiles(e.dataTransfer.files); });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

// ---------- new / save / download ----------
/** Start a new card in the editor (after offering to save the current one). → true when started. */
async function newCard() {
  if (!(await confirmLeave('starting a new card'))) return false;
  state = starterState(); markClean();
  view = 'new'; resetPreview(); fillForm(); showNotes(); saveDraft(); render();
  // after New card with random values: where to turn them off (once; older settings said so with hideRandomTip)
  if (randomNew && !hideRandomTip) tips.hint('random-values', '#btnNew', 'Filled with random values', 'Change this in the <b>settings</b> menu (gear, top right).',
    { actions: [{ label: 'Got it', primary: true }, { label: 'Turn off now', run: () => { $('#optRandomNew').checked = false; $('#optRandomNew').dispatchEvent(new Event('change')); } }] });
  return true;
}
let hideRandomTip = false;
$('#btnNew').addEventListener('click', newCard);
/** Save the card in the editor to the library. → true when saved. */
/** A saved card opened from an older version's render, unchanged: its new preview render becomes the stored image. */
async function storeOldRender(id, png) {
  const { updated } = state.oldRender;
  state.oldRender = null; // once per opening
  try {
    const { result } = await (await api(`/api/cards/${id}/render?updated=${encodeURIComponent(updated)}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png })).json();
    if (result === 'ok') status(`${$('#status').innerHTML} · saved image updated to v${esc(config.version)}`);
  } catch (e) { reportError('warn', `storing the new render failed: ${e.message}`); }
}
async function saveEditorCard() {
  const btn = $('#btnSave'); btn.disabled = true;
  try {
    const { cropInfo, artInfo, ...card } = state.card, sent = snap(state.card);
    const r = await (await api('/api/cards', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: state.id, card: { ...card, artInfo, cropInfo } }) })).json();
    state.id = r.id; state.clean = sent; state.dirty = isDirty(); // edits made while saving stay unsaved
    state.oldRender = null; // saving rendered it with this version
    updateTitle(); updateHistoryUI(); saveDraft();
    toast('Saved to the card library');
    if (REMEMBERED_FIELDS.some((k) => card.footer?.[k]?.trim())) tips.hint('remembered-values', '#editor input[name="footer.set"]', 'Values you used before',
      'Set code, Language, Artist and Copyright now suggest the values you save. Pick one or type a new one.', { delay: 800 });
    return true;
  } catch (e) { toast(`Save failed: ${e.message}`, 'error'); return false; }
  finally { btn.disabled = false; }
}
$('#btnSave').addEventListener('click', saveEditorCard);

// Before the editor gets another card: offer to save the current one when it has unsaved changes, or was never saved
// (a card read from an image, a new card that was edited). The untouched starter card is let go without asking.
const unsaved = () => isDirty() || (!state.id && snap(state.card) !== state.starter && snap(state.card) !== snap(BLANK()));
const leaveDlg = $('#leaveDlg');
async function confirmLeave(doing) {
  if (!unsaved()) return true;
  const name = state.card.name || 'Untitled';
  $('#leaveTitle').textContent = `Save “${name}” first?`;
  $('#leaveBody').textContent = state.id ? `It has changes that aren't saved. They are lost when you go on with ${doing} without saving.`
    : `This card isn't in the card library yet. It is lost when you go on with ${doing} without saving.`;
  leaveDlg.showModal();
  $('#leaveSave').focus();
  const choice = await new Promise((resolve) => {
    const done = (v) => { leaveDlg.close(); cleanup(); resolve(v); };
    const save = () => done('save'), discard = () => done('discard'), cancel = () => done('cancel'), esc = (e) => { e.preventDefault(); done('cancel'); };
    const cleanup = () => { $('#leaveSave').removeEventListener('click', save); $('#leaveDiscard').removeEventListener('click', discard);
      $('#leaveCancel').removeEventListener('click', cancel); leaveDlg.removeEventListener('cancel', esc); };
    $('#leaveSave').addEventListener('click', save); $('#leaveDiscard').addEventListener('click', discard);
    $('#leaveCancel').addEventListener('click', cancel); leaveDlg.addEventListener('cancel', esc);
  });
  if (choice === 'save') return saveEditorCard();
  return choice === 'discard';
}
// ---------- more menu ----------
placeMenuUnder('#moreMenu', '#btnMore');
/** Settings from the workspace (startup, or an imported settings file) into the UI. */
function applySettings(s) {
  if (['grid', 'table', 'overview'].includes(s.libView)) libView = s.libView;
  if (typeof s.libSort?.key === 'string' && Math.abs(s.libSort.dir) === 1) libSort = { key: s.libSort.key, dir: s.libSort.dir };
  if (/^(added|name|size):-?1$/.test(s.artSort || '')) artSort = s.artSort;
  if (Array.isArray(s.libHiddenColumns)) { hiddenCols = new Set(s.libHiddenColumns.filter((c) => c !== 'name')); applyCols({ save: false }); }
  if (Array.isArray(s.customCardTypes)) customTypes = s.customCardTypes.filter((t) => typeof t === 'string');
  if (s.rememberedValues && typeof s.rememberedValues === 'object') remembered = s.rememberedValues;
  if (Array.isArray(s.customSubtypes)) customSubs = s.customSubtypes.filter((t) => typeof t === 'string');
  if (isToken(s.tokenTemplate)) tokenTemplate = s.tokenTemplate;
  defaultSymbol = typeof s.defaultSetSymbol === 'string' ? s.defaultSetSymbol : null;
  assignedSymbols = s.assignedSymbols && typeof s.assignedSymbols === 'object' && !Array.isArray(s.assignedSymbols) ? s.assignedSymbols : {};
  if (typeof s.printGap === 'number' && s.printGap >= 0 && s.printGap <= 10) printGap = s.printGap;
  printMarks = s.printMarks !== false;
  printRerender = s.printRerender !== false;
  lastVersion = typeof s.lastVersion === 'string' ? s.lastVersion : null;
  dbLastQuery = typeof s.dbLastQuery === 'string' ? s.dbLastQuery : '';
  autoRerender = s.autoRerender === true; $('#optAutoRerender').checked = autoRerender;
  randomNew = s.randomNewCard !== false;
  hideRandomTip = s.hideRandomTip === true;
  tips.apply(s); $('#optTips').checked = !tips.off;
  $('#optRandomNew').checked = randomNew;
}
$('#menuExportAll').addEventListener('click', () => { $('#moreMenu').hidePopover(); saveAs('/api/backup/download'); toast('Preparing the backup ZIP…'); });
$('#menuExportSettings').addEventListener('click', () => { $('#moreMenu').hidePopover(); saveAs('/api/backup/settings'); });
$('#menuImportSettings').addEventListener('click', () => { $('#moreMenu').hidePopover(); $('#fileImportSettings').click(); });
$('#fileImportSettings').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    let doc; try { doc = JSON.parse(await f.text()); } catch { throw new Error('the file is not JSON'); }
    applySettings(await (await api('/api/backup/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doc) })).json());
    updateTypeUI(); if (lib.open) renderLib();
    toast(`Imported settings from “${f.name}”`);
  } catch (err) { toast(`Couldn't import settings: ${err.message}`, 'error'); }
});
$('#menuLogs').addEventListener('click', () => { $('#moreMenu').hidePopover(); saveAs('/api/logs/download'); toast('Downloading logs'); });

$('#btnDownload').addEventListener('click', async () => {
  if (renderPending || (previewPaused && !lastPng)) await render({ force: true }); // paused: render the latest card first
  if (!lastPng) return toast('Nothing rendered yet', 'error');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(lastPng); a.download = `${slug(state.card.name)}.png`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

// ---------- confirm modal ----------
const confirmDlg = $('#confirmDlg');
function confirmModal({ title, body, ok = 'Delete' }) {
  $('#confirmTitle').textContent = title;
  $('#confirmBody').innerHTML = body;
  $('#confirmOk').textContent = ok;
  confirmDlg.showModal();
  $('#confirmCancel').focus();
  return new Promise((resolve) => {
    const done = (v) => { confirmDlg.close(); cleanup(); resolve(v); };
    const yes = () => done(true), no = () => done(false), cancel = (e) => { e.preventDefault(); done(false); };
    const cleanup = () => { $('#confirmOk').removeEventListener('click', yes); $('#confirmCancel').removeEventListener('click', no); confirmDlg.removeEventListener('cancel', cancel); };
    $('#confirmOk').addEventListener('click', yes); $('#confirmCancel').addEventListener('click', no); confirmDlg.addEventListener('cancel', cancel);
  });
}
const nameList = (names, max = 12) => `<ul>${names.slice(0, max).map((n) => `<li>${esc(n)}</li>`).join('')}${names.length > max ? `<li>… and ${names.length - max} more</li>` : ''}</ul>`;

// Click selection shared by Cards and the Art library: shift-click starts selecting (or selects a range from the
// last clicked item); plain clicks toggle while selecting.
function clickSelect(e, grid, selected, anchorRef, sel) {
  const items = [...grid.querySelectorAll('.lib-item')], item = e.target.closest('.lib-item'), id = item.dataset.id;
  if (e.shiftKey && anchorRef.id && items.some((x) => x.dataset.id === anchorRef.id)) {
    const a = items.findIndex((x) => x.dataset.id === anchorRef.id), b = items.indexOf(item);
    for (const x of items.slice(Math.min(a, b), Math.max(a, b) + 1)) selected.add(x.dataset.id);
  } else if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  anchorRef.id = id;
  if (e.shiftKey) getSelection()?.removeAllRanges();
}
const libAnchor = { id: null }, artAnchor = { id: null };
// a card's thumbnail URL: changes when the card is edited or re-rendered, so the browser never shows an old one
/** A small tag (Cards table) on cards whose image an older version rendered (they print and download with the older look). */
const UNRENDERED = 'unrendered'; // the render version of a card saved without rendering (Bulk Edit, Table, CSV import)
const oldTag = (c) => (c.renderVersion === UNRENDERED
  ? '<span class="old-tag" title="Changed since its image was rendered, and not re-rendered yet (the re-render was stopped or failed). Settings menu → Re-render old cards">old</span>'
  : c.symbolOutdated && !(config.version && c.renderVersion !== config.version)
  ? '<span class="old-tag" title="Its image shows an old symbol: its Set\'s assigned symbol or the default symbol changed since. Settings menu → Re-render old cards">old symbol</span>'
  : config.version && c.renderVersion !== config.version
  ? `<span class="old-tag" title="Rendered with ${c.renderVersion ? `v${esc(c.renderVersion)}` : 'an older version'}, this is v${esc(config.version)}: its image may look different from how this version draws it. Settings menu → Re-render old cards">${c.renderVersion ? `v${esc(c.renderVersion)}` : 'old'}</span>` : '');
let rerenderWaiting = new Set(); // ids of the cards the job has queued or is rendering: tagged "Re-rendering…" in the library
/** The library's tag for a card: "Re-rendering…" while the background re-render job has it queued or is rendering it (it
 *  shows its old image meanwhile), else the old tag (table only: grid false) when its image is out of date. */
const cardTag = (c, { grid = false } = {}) => (rerenderWaiting.has(c.id)
  ? '<span class="rr-tag" title="Its image is drawn again in the background; until then it shows the old one"><span class="spin" aria-hidden="true"></span>Re-rendering…</span>'
  : grid ? '' : oldTag(c));
const thumbSrc = (c) => `${c.thumb}?v=${encodeURIComponent(`${c.updated}-${c.renderVersion || ''}-${c.renderSymbol || ''}`)}`;

// ---------- library ----------
const lib = $('#library');
let libCards = [], libSelecting = false;
const libSelected = new Set();
function updateLibSel() {
  $('#libGrid').classList.toggle('selecting', libSelecting);
  $('#libSel').hidden = !libSelecting;
  if (libSelecting) selectTip();
  $('#btnLibSelect').hidden = libSelecting || libView === 'table'; // the table has its own checkboxes
  const n = libSelected.size, shown = shownCards();
  $('#libSelCount').textContent = `${n} selected`;
  $('#btnLibSelOverview').classList.toggle('off', libView === 'overview'); // invisible, not removed: the bar doesn't shift
  $('#btnLibSelOverview').disabled = $('#btnLibSelZip').disabled = $('#btnLibSelPrint').disabled = $('#btnLibSelDel').disabled = $('#btnLibSelEdit').disabled = !n;
  const allShown = shown.length > 0 && shown.every((c) => libSelected.has(c.id));
  $('#btnLibSelAll').textContent = allShown ? 'Select none' : 'Select all';
  for (const el of $('#libGrid').querySelectorAll('.lib-item')) {
    el.classList.toggle('selected', libSelected.has(el.dataset.id));
    el.setAttribute('aria-pressed', libSelecting ? String(libSelected.has(el.dataset.id)) : 'false');
  }
  for (const tr of $('#libRows').querySelectorAll('tr[data-id]')) {
    const on = libSelected.has(tr.dataset.id);
    tr.classList.toggle('selected', on); tr.querySelector('.row-check').checked = on;
  }
  const all = $('#libTableAll'), some = shown.some((c) => libSelected.has(c.id));
  all.checked = allShown; all.indeterminate = some && !allShown;
  if (libView === 'overview') renderOverview();
}

// Grid (card images) or Table (card data, editable in place); both show the same filtered list.
// Preferences live in the workspace (/api/settings): the desktop app gets a new port, so a new localStorage, at every start.
const saveSetting = (key, value) => api('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [key]: value }) })
  .catch((e) => toast(`Couldn't save the setting: ${e.message}`, 'error'));
let libView = 'grid';
let libSort = { key: 'updated', dir: -1 };
const HOLO_STAMPS = [['blank', 'Blank'], ['design', 'With design'], ['none', 'None']];
const RARITIES = [['C', 'Common'], ['U', 'Uncommon'], ['R', 'Rare'], ['M', 'Mythic'], ['S', 'Special']];
const FRAMES = [['regular', 'Regular'], ['borderless', 'Borderless'], ['token', 'Token'], ['token-full', 'Token, full art'], ['token-borderless', 'Token, borderless']];
const TABLE_KEYS = ['name', 'mana', 'type', 'oracle', 'flavor', 'pt', 'template', 'footer.rarity', 'holoStamp', 'footer.number', 'footer.set', 'ownSymbol',
  'footer.language', 'footer.artist', 'footer.year', 'footer.note', 'footer.copyright'];
const artState = (c) => (c.needsArt ? 'missing' : c.artId ? 'yes' : 'none');
/** A table cell's value as shown: selects show the default the renderer uses for an empty value. */
const cellValue = (c, key) => (key === 'template' ? c.template || 'regular' : key === 'footer.rarity' ? c.footer?.rarity || 'C'
  : key === 'holoStamp' ? (HOLO_STAMPS.some(([v]) => v === c.holoStamp) ? c.holoStamp : 'blank')
  : key === 'art' ? artState(c) : key === 'ownSymbol' ? symbolView({ preset: c.setSymbolPreset, id: c.setSymbolId }, 'C').label
  : String(getPath(c, key) ?? ''));
/** The cards filtered by the search text and the set ('*' all, '' cards without a set code), in the library's sort order. */
function shownCards(search = $('#libSearch').value, set = $('#libSet').value) {
  const q = search.trim().toLowerCase();
  const list = libCards.filter((c) => (set === '*' || setCode(c) === set)
    && (!q || [c.name, c.mana, c.type, c.oracle, c.flavor, c.pt, ...Object.values(c.footer || {})].join('\n').toLowerCase().includes(q)));
  const { key, dir } = libSort; // one order for grid and table (Sort menu, or a table column header)
  return list.sort((a, b) => {
    if (key === 'mana') return dir * compareManaCosts(a.mana, b.mana); // no mana cost lowest: first ascending, last descending
    const x = cellValue(a, key), y = cellValue(b, key);
    if (!x !== !y) return x ? -1 : 1; // empty values last either way
    return dir * x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' });
  });
}
/** A Set's icon before its code (Overview): its Assigned symbol (rare), or an empty slot of the same width. */
const setSymbolImg = (code) => { const u = setIconUrl(code); return u ? `<img class="set-sym" src="${esc(u)}" alt="">` : '<span class="set-sym"></span>'; };
/** A Set dropdown (Card library, Print): every Set code the saved cards use, with its symbol and how many cards; keeps the choice when it still exists. */
function fillSets(sel) {
  const counts = new Map();
  for (const c of libCards) counts.set(setCode(c), (counts.get(setCode(c)) || 0) + 1);
  const sets = [...counts.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  sel.setOptions([{ value: '*', label: 'All sets', count: libCards.length },
    ...sets.map((k) => ({ value: k, label: k, count: counts.get(k), img: setIconUrl(k) })),
    ...(counts.get('') ? [{ value: '', label: 'No set code', count: counts.get('') }] : [])]);
}
/** Redraw the Sets' icons (Set dropdowns, Overview, Table, Set symbol slots) after the Set symbols or an Assigned symbol changed. */
function refreshSetSymbols() {
  updateLibSetSymbol();
  if (bulkDlg.open) updateBulk(); // its Set code slot, and how many selected cards are in sets with an Assigned symbol
  for (const el of $('#libRows').querySelectorAll('input[data-k="footer.set"]')) showCellSlot(el);
  for (const tr of $('#libRows').querySelectorAll('tr[data-id]')) showRowOwnSymbol(tr.dataset.id); // locked or not
  if (!libCards.length) return;
  fillSets($('#libSet')); fillSets($('#printSet'));
  if (lib.open && libView === 'overview') renderOverview();
}
const libBody = () => $(libView === 'table' ? '#libRows' : libView === 'overview' ? '#libOverview' : '#libGrid');
const libEmpty = () => (libCards.length ? 'No cards match the filter.' : 'No saved cards yet. Start one with <b>New card</b>; <b>Save</b> keeps it here.');

// ---------- Overview: statistics of the Shown cards: the selected ones (hidden ones too), or else every card the filter and Set show ----------
const COLOR_LABEL = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', Multicolor: 'Multicolor', Colorless: 'Colorless' };
const RARITY_LABEL = Object.fromEntries(RARITIES), SET_RARITIES = RARITIES.slice(0, 4); // the per-set table splits C/U/R/M
const pct = (n, total) => (total ? `${Math.round((n / total) * 100)}%` : '0%');
/** Labelled horizontal bars: [key, label, count] rows, each bar as long as its share of the total; with a class
 * prefix (cls), each bar and its label's dot take that key's color (cls-key). */
const barList = (rows, total, cls = '') => `<div class="ov-bars">${rows.map(([key, label, n]) => `
  <div class="ov-row"><span class="ov-label">${cls ? `<span class="ov-pip ${cls}-${esc(key)}" aria-hidden="true"></span>` : ''}${esc(label)}</span>
    <span class="ov-track"><span class="ov-bar ${cls}${cls ? `-${esc(key)}` : ''}" style="width:${total ? (n / total) * 100 : 0}%"></span></span>
    <span class="ov-n">${n}</span><span class="ov-pct">${pct(n, total)}</span></div>`).join('')}</div>`;
/** A donut of [key, label, count] rows (keys colored by cls-key), the total in its middle, and a legend with counts and shares. */
function donut(rows, total, cls) {
  const R = 40, C = 2 * Math.PI * R;
  let at = 0;
  const arcs = rows.filter(([, , n]) => n).map(([key, label, n]) => {
    const len = (n / total) * C, arc = `<circle class="${cls}-${esc(key)}" r="${R}" cx="50" cy="50" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-at}"><title>${esc(label)}: ${n} (${pct(n, total)})</title></circle>`;
    at += len; return arc;
  }).join('');
  return `<div class="ov-donut-wrap"><svg class="ov-donut" viewBox="0 0 100 100" role="img" aria-label="${rows.filter(([, , n]) => n).map(([, l, n]) => `${esc(l)} ${n}`).join(', ')}">
    <circle class="ov-donut-track" r="${R}" cx="50" cy="50"/><g transform="rotate(-90 50 50)">${arcs}</g>
    <text x="50" y="50" class="ov-donut-n">${total}</text><text x="50" y="63" class="ov-donut-sub">${total === 1 ? 'card' : 'cards'}</text></svg>
    <div class="ov-legend">${rows.map(([key, label, n]) => `<div class="ov-legend-row${n ? '' : ' zero'}"><span class="ov-pip ${cls}-${esc(key)}" aria-hidden="true"></span><span class="ov-label">${esc(label)}</span><span class="ov-n">${n}</span><span class="ov-pct">${pct(n, total)}</span></div>`).join('')}</div></div>`;
}
function overviewHeading(s) {
  const set = $('#libSet').value, q = $('#libSearch').value.trim();
  const what = libSelected.size ? [plural(s.count, 'selected card')]
    : [set === '*' ? (q ? '' : 'All sets') : set ? `${setSymbolImg(set)}Set ${esc(set)}` : 'No set code', q ? `matching “${esc(q)}”` : '', plural(s.count, 'card')].filter(Boolean);
  return `<h3 class="ov-title">${what.join(' · ')}${s.tokens ? ` <span class="ov-tokens">+ ${plural(s.tokens, 'token')}</span>` : ''}</h3>`;
}
function renderOverview() {
  const counted = libSelected.size ? libCards.filter((c) => libSelected.has(c.id)) : shownCards();
  if (!counted.length) { $('#libOverview').innerHTML = `<div class="lib-empty">${libEmpty()}</div>`; return; }
  const s = cardStats(counted), curveTotal = Object.values(s.curve).reduce((a, b) => a + b, 0), curveMax = Math.max(1, ...Object.values(s.curve));
  if (!s.count) { $('#libOverview').innerHTML = `${overviewHeading(s)}<div class="lib-empty">Only tokens here: they are left out of the statistics.</div>`; return; }
  $('#libOverview').innerHTML = overviewHeading(s) + `<div class="ov-panels">
    <section class="ov-panel"><h4>Card color</h4>
      ${donut(Object.entries(s.colors).map(([k, n]) => [k, COLOR_LABEL[k], n]), s.count, 'ov-c')}
      <p class="ov-pips" title="How many symbols of each color the mana costs have; a hybrid symbol counts for each of its colors">Pips: ${COLORS.map((k) => `<span class="ov-pip ov-c-${k}" aria-hidden="true"></span>${k} ${s.pips[k]}`).join(' · ')}</p>
    </section>
    <section class="ov-panel"><h4>Mana curve</h4>
      <div class="ov-curve">${Object.entries(s.curve).map(([k, n]) => `
        <div class="ov-col" title="Mana value ${k}: ${plural(n, 'card')} (${pct(n, curveTotal)})"><span class="ov-n">${n}</span>
          <span class="ov-col-track"><span class="ov-col-bar" style="height:${(n / curveMax) * 100}%"></span></span>
          <span class="ov-label">${k}</span><span class="ov-pct">${pct(n, curveTotal)}</span></div>`).join('')}</div>
      <p class="ov-note">Cards with no mana cost are left out.</p>
    </section>
    <section class="ov-panel"><h4>Card type</h4>
      ${barList(Object.entries(s.types).map(([k, n]) => [k, k, n]), s.count)}
      <p class="ov-note">A card with several types (Artifact Creature) counts under each.</p>
    </section>
    <section class="ov-panel"><h4>Rarity</h4>
      ${barList(Object.entries(s.rarities).map(([k, n]) => [k, RARITY_LABEL[k], n]), s.count, 'ov-r')}
    </section>
    ${s.sets.length > 1 ? `<section class="ov-panel ov-wide"><h4>Sets</h4>
      <table class="ov-sets"><thead><tr><th>Set code</th><th>Cards</th>${SET_RARITIES.map(([k, label]) => `<th title="${label}">${k}</th>`).join('')}</tr></thead>
      <tbody>${s.sets.map((r) => `<tr><td>${r.set ? `${setSymbolImg(r.set)}${esc(r.set)}` : '<span class="muted">No set code</span>'}</td><td>${r.count}</td>${SET_RARITIES.map(([k]) => `<td>${r.rarities[k]}</td>`).join('')}</tr>`).join('')}</tbody></table>
    </section>` : ''}
  </div>`;
}

function renderLib() {
  const table = libView === 'table', overview = libView === 'overview', cards = overview ? [] : shownCards();
  setSeg('#libView', libView);
  updateLibSetSymbol();
  $('#libSortSel').hidden = table || overview; // the table sorts by its column headers; order doesn't matter in the Overview
  if (overview) tips.hint('overview', '#libSet', 'Statistics of your cards', 'Pick a set, filter or select cards: the Overview counts them by card color, mana curve, card type and rarity.');
  if (table) tips.hint('table-view', '#libTable thead th.c-name', 'Edit cards in place', 'Click a cell to change it; Enter saves the card, and its image is re-rendered in the background. The slot in a Set code cell assigns the set\'s <b>Assigned symbol</b>; the <b>Own symbol</b> column is each card\'s own. <b>Columns</b> picks what is shown, the <b>CSV</b> menu exports and imports spreadsheets.');
  const sortVal = `${libSort.key}:${libSort.dir}`;
  if ([...$('#libSortSel').options].some((o) => o.value === sortVal)) $('#libSortSel').value = sortVal;
  $('#libGrid').hidden = libView !== 'grid'; $('#libOverview').hidden = !overview; $('#libTableWrap').hidden = $('#libTableNew').hidden = !table;
  for (const b of ['#btnLibCols', '#btnLibCsv']) $(b).hidden = !table;
  const empty = libEmpty();
  // the library is where the app opens: a blank card to start a new one, and the card left in the editor if unsaved
  const draft = unsaved() && !state.id ? state.card.name || 'Untitled' : null;
  if (overview) { /* updateLibSel draws it: it follows the selection */ } else if (table) {
    for (const th of $('#libTable').querySelectorAll('th[data-sort]')) th.setAttribute('aria-sort', th.dataset.sort === libSort.key ? (libSort.dir > 0 ? 'ascending' : 'descending') : 'none');
    // New card (and an unsaved draft) above the table, where it stays while the rows scroll
    $('#libTableNew').innerHTML = `<button type="button" class="btn small" data-new><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg>New card</button>${draft ? `<button type="button" class="btn small ghost" data-continue>Continue “${esc(draft)}” (not saved)</button>` : ''}`;
    $('#libRows').innerHTML = (cards.length ? cards.map(tableRow).join('') : `<tr><td colspan="20" class="lib-empty">${empty}</td></tr>`);
    for (const el of $('#libRows').querySelectorAll('input[data-k="footer.set"]')) showCellSlot(el);
    requestAnimationFrame(() => $('#libTable').style.setProperty('--sticky-open', `${$('#libTable th.c-check').offsetWidth}px`)); // the open column sticks right after the checkbox
  } else {
    $('#libGrid').innerHTML = `<div class="lib-new" role="button" tabindex="0" data-new><span class="blank"><span class="plus">+</span></span><span class="name">New card</span><span class="when">${randomNew ? 'Start with random values' : 'Start from a blank card'}</span></div>`
      + (draft ? `<div class="lib-new draft" role="button" tabindex="0" data-continue><span class="blank"><span class="plus">✎</span></span><span class="name">${esc(draft)}</span><span class="when">Not saved · continue editing</span></div>` : '')
      + (cards.length ? cards.map((c) => `
      <div class="lib-item" role="button" tabindex="0" data-id="${c.id}">
        <img src="${thumbSrc(c)}" alt="" loading="lazy">
        <span class="check" aria-hidden="true">✓</span>
        <span class="rr-slot">${cardTag(c, { grid: true })}</span>
        <span class="name">${esc(c.name || 'Untitled')}</span>
        <span class="when">${new Date(c.updated).toLocaleString()}</span>
        <button class="del" data-del="${c.id}" aria-label="Delete ${esc(c.name || 'card')}" title="Delete">✕</button>
      </div>`).join('') : `<div class="lib-empty">${empty}</div>`);
  }
  updateLibSel();
}
const options = (list, v) => list.map(([k, label]) => `<option value="${k}"${k === v ? ' selected' : ''}>${label}</option>`).join('');
function tableCell(c, key) {
  const v = cellValue(c, key), k = `data-k="${key}"`;
  if (key === 'template') return `<select ${k}>${options(FRAMES, v)}</select>`;
  if (key === 'footer.rarity') return `<select ${k}>${options(RARITIES, v)}</select>`;
  if (key === 'holoStamp') return `<select ${k} title="Shown on rare and mythic cards">${options(HOLO_STAMPS, v)}</select>`;
  if (key === 'ownSymbol') return ownSymbolButton(ownSymbolView(c), 'libOwnSymbolMenu'); // the editor's control
  if (key === 'oracle' || key === 'flavor') return `<textarea ${k} rows="1" spellcheck="false">${esc(v)}</textarea>`;
  const ph = { name: 'Untitled', 'footer.language': 'EN', 'footer.year': String(new Date().getFullYear()) }[key] || '';
  const input = `<input ${k} size="1" value="${esc(v)}" placeholder="${ph}" spellcheck="false">`;
  // the editor's Set code box: the Set symbol slot (drawn by showCellSlot once the row is in the page), then the code
  if (key === 'footer.set') return `<span class="set-code-box"><button type="button" class="set-slot empty" aria-label="Set symbol: none"><img class="off" alt="" width="18" height="18"></button>${input}</span>`;
  return input;
}
/** The Set symbol slot of a Table Set code cell: the Assigned symbol of the code the cell holds (typed or saved). */
const showCellSlot = (input) => showSetSlot(input.closest('.set-code-box').querySelector('.set-slot'), input.value);
const ART_BADGE = { yes: '<span class="badge ok" title="Has art">Art</span>', missing: '<span class="badge" title="Opened from a card image; its original art is not in the art library yet">Missing</span>', none: '<span class="muted">—</span>' };
const tableRow = (c) => `
  <tr data-id="${c.id}" class="${c.footerOn ? '' : 'footer-off'}">
    <td class="c-check"><input type="checkbox" class="row-check" aria-label="Select ${esc(c.name || 'Untitled')}"></td>
    <td class="c-open"><button class="row-open" data-open aria-label="Open ${esc(c.name || 'Untitled')} in the editor" title="Open in the editor"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="2.1" fill="currentColor"/></svg></button></td>
    ${TABLE_KEYS.map((key) => `<td class="c-${key.replace('footer.', '')}"${key.startsWith('footer.') && !c.footerOn ? ' title="Collector info is off for this card: editing a collector field turns it on"' : ''}>${tableCell(c, key)}</td>`).join('')}
    <td class="c-art">${ART_BADGE[artState(c)]}</td>
    <td class="c-when">${new Date(c.updated).toLocaleString()}${cardTag(c)}</td>
    <td class="c-act"><span class="row-state"></span><button class="row-del" data-del="${c.id}" aria-label="Delete ${esc(c.name || 'card')}" title="Delete">✕</button></td>
  </tr>`;
async function openLibrary() {
  // the filter and the Set start empty at every opening, so a forgotten one never hides cards
  if (!lib.open) { libSelecting = false; libSelected.clear(); $('#libSearch').value = ''; $('#libSet').value = '*'; lib.showModal(); }
  if (!libCards.length) libBody().innerHTML = libView === 'table' ? '<tr><td colspan="20" class="lib-empty">Loading…</td></tr>' : '<div class="lib-empty">Loading…</div>';
  try {
    libCards = await (await api('/api/cards')).json();
    for (const id of [...libSelected]) if (!libCards.some((c) => c.id === id)) libSelected.delete(id);
  } catch (e) { libCards = []; libBody().innerHTML = `<div class="lib-empty">${esc(e.message)}</div>`; return; }
  fillSets($('#libSet'));
  renderLib();
}
async function deleteCards(ids) {
  const names = ids.map((id) => libCards.find((c) => c.id === id)?.name || 'Untitled');
  const ok = await confirmModal({
    title: ids.length === 1 ? `Delete “${names[0]}”?` : `Delete ${ids.length} cards?`,
    body: `${ids.length === 1 ? 'The card and its rendered image are' : 'These cards and their rendered images are'} removed from the card library. This can't be undone.${ids.length > 1 ? nameList(names) : ''}`,
  });
  if (!ok) return;
  await Promise.all(ids.map((id) => api(`/api/cards/${id}`, { method: 'DELETE' })));
  if (ids.includes(state.id)) { state.id = null; state.dirty = true; state.clean = null; updateTitle(); }
  for (const id of ids) libSelected.delete(id);
  toast(`Deleted ${ids.length === 1 ? `“${names[0]}”` : `${ids.length} cards`}`);
  return openLibrary();
}
async function loadCard(id, { warnings = [], artNote = '' } = {}) {
  if (!(await confirmLeave('opening this card'))) return;
  const { card, updated, renderVersion, renderSymbol, symbolOutdated } = await (await api(`/api/cards/${id}`)).json();
  state = { id, card: { ...BLANK(), ...card, footer: { ...BLANK().footer, ...card.footer } }, warnings, artNote, renderNotes: [], dirty: false }; markClean();
  // rendered with an older version or showing an old symbol: the preview's render replaces the stored image, see render()
  state.oldRender = (config.version && renderVersion !== config.version) || symbolOutdated ? { updated } : null;
  resetPreview(`/api/cards/${id}/png?v=${encodeURIComponent(`${updated}-${renderVersion || ''}-${renderSymbol || ''}`)}`); // its saved image until the render is in
  view = card.sourceId ? 'split' : 'new';
  lib.close(); batchDlg.close(); fillForm(); showNotes(); saveDraft(); render();
}
function saveAs(href, filename = '') {
  const a = document.createElement('a');
  a.href = href; a.download = filename; // empty: the server's file name (Content-Disposition)
  document.body.appendChild(a); a.click(); a.remove();
}
async function downloadZip(ids, filename, endpoint = '/api/cards/zip') { // also other POST {ids} downloads (print PDF)
  const blob = await (await api(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) })).blob();
  const href = URL.createObjectURL(blob);
  saveAs(href, filename);
  setTimeout(() => URL.revokeObjectURL(href), 5000);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
// New card / continue tiles (grid and table)
lib.addEventListener('click', async (e) => {
  if (e.target.closest('[data-continue]')) return lib.close();
  if (e.target.closest('[data-new]') && await newCard()) lib.close();
});
lib.addEventListener('keydown', (e) => { const t = e.target.closest('.lib-new'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.click(); } });
$('#libGrid').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (del) { e.stopPropagation(); return deleteCards([del.dataset.del]).catch((err) => toast(err.message, 'error')); }
  const item = e.target.closest('.lib-item');
  if (!item) return;
  if (libSelecting || e.shiftKey) { if (!libSelecting) { libSelecting = true; libAnchor.id = null; } clickSelect(e, $('#libGrid'), libSelected, libAnchor); return updateLibSel(); }
  loadCard(item.dataset.id).catch((err) => toast(err.message, 'error'));
});
$('#libGrid').addEventListener('keydown', (e) => { const item = e.target.closest('.lib-item'); if (item && (e.key === 'Enter' || (libSelecting && e.key === ' '))) { e.preventDefault(); item.click(); } });
$('#btnLibSelect').addEventListener('click', () => { libSelecting = true; updateLibSel(); });
const selectTip = () => tips.hint('select', '#btnLibSelEdit', 'Work on many cards', '<b>Shift</b>+click selects a range. <b>Edit</b> changes the set, symbol, frame, numbering… of all selected cards at once.');
$('#btnLibSelDone').addEventListener('click', () => { libSelecting = false; libSelected.clear(); libAnchor.id = null; updateLibSel(); });
const selectShown = (on) => { for (const c of shownCards()) libSelected[on ? 'add' : 'delete'](c.id); };
$('#btnLibSelAll').addEventListener('click', () => { const shown = shownCards(); selectShown(!shown.every((c) => libSelected.has(c.id))); updateLibSel(); });
$('#btnLibSelDel').addEventListener('click', () => deleteCards([...libSelected]).catch((err) => toast(err.message, 'error')));
$('#btnLibSelZip').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const cards = await askAboutStale(libCards.filter((c) => libSelected.has(c.id)));
    if (!cards) return;
    await downloadZip(cards.map((c) => c.id), `cards-${stamp()}.zip`); toast(`Downloading ${plural(cards.length, 'card')}`);
  }
  catch (err) { toast(`Download failed: ${err.message}`, 'error'); }
  finally { btn.disabled = !libSelected.size; }
});
$('#btnLibSelPrint').addEventListener('click', () => openPrint([...libSelected]));
$('#btnLibrary').addEventListener('click', openLibrary);
function setLibView(v) {
  if (!v || v === libView) return;
  libView = v; saveSetting('libView', v);
  if (v === 'table') libSelecting = libSelecting || libSelected.size > 0;
  renderLib();
}
$('#libView').addEventListener('click', (e) => setLibView(e.target.closest('button[data-value]')?.dataset.value));
$('#btnLibSelOverview').addEventListener('click', () => setLibView('overview'));
$('#libSearch').addEventListener('input', renderLib);
$('#libSet').addEventListener('change', renderLib);
$('#libSet').anchor = $('#libSetBox');
// A Set's Assigned symbol: the slot in the Set box shows it (rare) and assigns, changes or removes it; only for one Set
// with a code (disabled otherwise: it keeps its place, so the header doesn't move)
const oneSet = () => { const set = $('#libSet').value; return set === '*' ? '' : set; };
function updateLibSetSymbol() {
  const set = oneSet();
  if (set && lib.open) tips.hint('lib-set-slot', '#btnLibSetSymbol', 'A symbol for this set', 'Click this slot to assign a Set symbol to the set: every card of the set shows it, tokens included, until you remove it.');
  showSetSlot($('#btnLibSetSymbol'), set, 'Pick one set to assign it a Set symbol');
}
$('#btnLibSetSymbol').addEventListener('click', () => { if (oneSet()) changeAssignment(oneSet()); });

// Table columns: the menu lists every data column; hidden ones are remembered per browser. The checkbox, open and
// actions columns always show.
const colOf = (key) => (key === 'updated' ? 'when' : key.replace('footer.', ''));
const TABLE_COLS = [...$('#libTable').querySelectorAll('th[data-sort]')].map((th) => {
  const col = colOf(th.dataset.sort); th.classList.add(`c-${col}`);
  return { col, label: th.textContent.trim() === '#' ? 'Number' : th.textContent.trim() };
});
let hiddenCols = new Set();
const colStyle = document.head.appendChild(document.createElement('style'));
function applyCols({ save = true } = {}) {
  colStyle.textContent = [...hiddenCols].map((c) => `.lib-table .c-${c} { display: none; }`).join('\n');
  if (save) saveSetting('libHiddenColumns', [...hiddenCols]);
  for (const cb of $('#libColsList').querySelectorAll('input')) cb.checked = !hiddenCols.has(cb.value);
  const n = hiddenCols.size;
  $('#btnLibCols').textContent = n ? `Columns (${TABLE_COLS.length - n}/${TABLE_COLS.length})` : 'Columns';
}
$('#libColsList').style.gridTemplateRows = `repeat(${Math.ceil(TABLE_COLS.length / 2)}, auto)`;
$('#libColsList').innerHTML = TABLE_COLS.map(({ col, label }) => `<label${col === 'name' ? ' title="The name is always shown"' : ''}><input type="checkbox" value="${col}"${col === 'name' ? ' disabled' : ''}> ${esc(label)}</label>`).join('');
$('#libColsList').addEventListener('change', (e) => { hiddenCols[e.target.checked ? 'delete' : 'add'](e.target.value); applyCols(); });
$('#btnLibColsAll').addEventListener('click', () => { hiddenCols.clear(); applyCols(); });
$('#btnLibColsNone').addEventListener('click', () => { hiddenCols = new Set(TABLE_COLS.map((c) => c.col).filter((c) => c !== 'name')); applyCols(); }); // the name stays
placeMenuUnder('#libColsMenu', '#btnLibCols', 'left');
applyCols({ save: false });

// ---------- Cards table: CSV export / import ----------
placeMenuUnder('#libCsvMenu', '#btnLibCsv');
$('#menuLibExport').addEventListener('click', () => { $('#libCsvMenu').hidePopover(); saveAs('/api/cards/export/csv'); }); // named by the server
$('#menuLibImport').addEventListener('click', () => { $('#libCsvMenu').hidePopover(); $('#fileLibImport').click(); });
const importDlg = $('#importDlg');
let importPlan = null;
$('#fileLibImport').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    importPlan = await (await api('/api/cards/import/preview', { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: f })).json();
    showImport(f.name, importPlan);
  } catch (err) { toast(`Couldn't read “${f.name}”: ${err.message}`, 'error'); }
});
const shorten = (s, n = 60) => { s = String(s).replace(/\n/g, ' ⏎ '); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
function showImport(fileName, p) {
  const n = p.updates.length;
  $('#importTitle').textContent = `Import “${fileName}”`;
  $('#importSummary').textContent = `${plural(p.rows, 'row')}: ${n ? `${plural(n, 'card')} to update` : 'nothing to update'}`
    + `${p.unchanged.length ? ` · ${p.unchanged.length} already the same` : ''}${p.unmatched.length ? ` · ${p.unmatched.length} not found` : ''}`
    + `${p.ambiguous.length ? ` · ${p.ambiguous.length} ambiguous` : ''}${p.errors.length ? ` · ${plural(p.errors.length, 'error')}` : ''}.`
    + ` Columns: ${p.columns.join(', ')}.`;
  const section = (title, cls, items) => (items.length ? `<h3 class="${cls}">${title}</h3><ul class="${cls}">${items.join('')}</ul>` : '');
  const line = (r) => `<span class="ln">line ${r.row}</span>`;
  $('#importBody').innerHTML =
    section(`Will be updated (${n})`, 'upd', p.updates.map((u) => `<li>${line(u)}<b>${esc(u.name)}</b><ul>${u.changes.map((c) =>
      `<li><span class="f">${esc(c.label)}</span> <s>${esc(shorten(c.from)) || '<i>empty</i>'}</s> → <span class="to">${esc(shorten(c.to)) || '<i>empty</i>'}</span></li>`).join('')}</ul></li>`))
    + section(`Not found: no saved card with this name (${p.unmatched.length})`, 'skip', p.unmatched.map((r) => `<li>${line(r)}${esc(r.name)}</li>`))
    + section(`Ambiguous: several saved cards share the name, so they are skipped. Add the id column from an export to pair them (${p.ambiguous.length})`, 'skip',
      p.ambiguous.map((r) => `<li>${line(r)}${esc(r.name)} <span class="muted">(${r.count} cards)</span></li>`))
    + section(`Errors (${p.errors.length})`, 'err', p.errors.map((r) => `<li>${line(r)}${r.name ? `<b>${esc(r.name)}</b>: ` : ''}${esc(r.message)}</li>`))
    + (p.ignored.length ? `<p class="muted">Ignored columns: ${p.ignored.map(esc).join(', ')}</p>` : '')
    + (n ? '<p class="muted">The cards are saved at once and re-rendered in the background. Columns not in the file stay as they are; an empty cell empties the field (an empty frame or rarity keeps it).</p>' : '');
  $('#importApply').textContent = n ? `Update ${plural(n, 'card')}` : 'Update cards';
  $('#importApply').disabled = !n;
  importDlg.showModal();
}
$('#importCancel').addEventListener('click', () => importDlg.close());
$('#importApply').addEventListener('click', async () => {
  const updates = importPlan?.updates || [];
  if (!updates.length) return;
  importDlg.close(); importPlan = null; // saved at once, re-rendered in the background: nothing to wait for
  await patchCards(updates.map((u) => ({ id: u.id, name: u.name, patch: u.patch })));
});

// ---------- Cards table: edit in place ----------
const rowEl = (id) => $('#libRows').querySelector(`tr[data-id="${id}"]`);
function rowState(id, html = '', cls = '', title = '') {
  const st = rowEl(id)?.querySelector('.row-state');
  if (st) { st.innerHTML = html; st.className = `row-state ${cls}`; st.title = title; }
}
const rowChains = new Map(), rowPending = new Map(); // one edit per card at a time, in order
async function commitCell(el) {
  const id = el.closest('tr').dataset.id, key = el.dataset.k, c = libCards.find((x) => x.id === id);
  if (!c) return;
  const value = el.tagName === 'TEXTAREA' ? el.value.replace(/\s+$/, '') : el.value.trim();
  el.value = value;
  const before = cellValue(c, key);
  if (value === before) return;
  const footer = key.startsWith('footer.'), wasOn = c.footerOn, old = getPath(c, key);
  setPath(c, key, value);
  if (footer) { c.footerOn = true; el.closest('tr').classList.remove('footer-off'); }
  showRowOwnSymbol(id); // a new rarity: its thumbnail follows; a new Set code: the lock follows
  await saveRow(c, footer ? { footer: { [key.slice(7)]: value } } : { [key]: value }, () => {
    setPath(c, key, old); if (footer) c.footerOn = wasOn;
    const cell = rowEl(id)?.querySelector(`[data-k="${key}"]`);
    if (cell && document.activeElement !== cell) { cell.value = cellValue(c, key); if (key === 'footer.set') showCellSlot(cell); }
  });
}
/**
 * Save `patch` to card `c` from its Table row (a cell, the Own symbol control): after the card's earlier edits, with the
 * row's saving / saved / error state, then the background re-render, the card's tags and the editor's copy. `c` already
 * shows the change; on failure `undo()` puts it back, the row is redrawn and a toast says why.
 */
async function saveRow(c, patch, undo) {
  const id = c.id;
  rowPending.set(id, (rowPending.get(id) || 0) + 1);
  rowState(id, '<span class="spin"></span>', '', 'Saving…');
  const run = (rowChains.get(id) || Promise.resolve()).then(() =>
    api(`/api/cards/${id}/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }));
  rowChains.set(id, run.catch(() => {}));
  let failed = null;
  try { await run; c.updated = new Date().toISOString(); } catch (err) { failed = err; }
  const left = rowPending.get(id) - 1;
  if (left) rowPending.set(id, left); else rowPending.delete(id);
  if (failed) {
    undo();
    showRowOwnSymbol(id);
    rowState(id, '!', 'error', failed.message);
    return toast(`Couldn't save “${c.name || 'Untitled'}”: ${failed.message}`, 'error');
  }
  if (!left) {
    rowState(id, '✓', 'ok', 'Saved');
    setTimeout(() => { if (!rowPending.has(id) && rowEl(id)?.querySelector('.row-state.ok')) rowState(id); }, 1500);
  }
  rerenderWaiting.add(id); showCardTags([id]); // queued by the save: re-rendered in the background
  watchRerender();
  refreshEditor([id]);
}
/** Redraw the Own symbol control of card `id`'s Table row from the card. */
function showRowOwnSymbol(id) {
  const btn = rowEl(id)?.querySelector('.c-ownSymbol .own-symbol'), c = libCards.find((x) => x.id === id);
  if (btn && c) showOwnSymbolButton(btn, ownSymbolView(c));
}
// A row's Own symbol control: one menu for every row (index.html), filled for the row whose control was clicked. An
// item picked saves the card at once, like a cell edit. Choosing a design turns collector info on, as in the editor.
const rowCard = (btn) => libCards.find((x) => x.id === btn?.closest('tr')?.dataset.id);
function saveOwnSymbol(btn, choice) {
  const c = rowCard(btn);
  if (!c) return;
  const old = { setSymbolPreset: c.setSymbolPreset, setSymbolId: c.setSymbolId, footerOn: c.footerOn };
  const turnOn = !!choice.setSymbolPreset && c.footerOn === false;
  Object.assign(c, { setSymbolPreset: choice.setSymbolPreset || null, setSymbolId: choice.setSymbolId || null });
  if (turnOn) { c.footerOn = true; rowEl(c.id)?.classList.remove('footer-off'); }
  showRowOwnSymbol(c.id);
  // the patch API turns collector info on with any collector field: the Set code, as it is
  const patch = choice.setSymbolPreset ? { setSymbolPreset: choice.setSymbolPreset, ...(turnOn ? { footer: { set: c.footer?.set ?? '' } } : {}) } : { setSymbolId: choice.setSymbolId || null };
  return saveRow(c, patch, () => { Object.assign(c, old); if (turnOn) rowEl(c.id)?.classList.add('footer-off'); });
}
const libOwnSymbol = ownSymbolRows($('#libRows'), $('#libOwnSymbolField'), {
  view: (btn) => ownSymbolView(rowCard(btn)),
  async choose(btn) {
    const c = rowCard(btn);
    const id = c ? await pickSymbol(c.setSymbolPreset) : undefined;
    if (id !== undefined) saveOwnSymbol(btn, { setSymbolPreset: id || null }); // '': Use default
  },
  async upload(btn, f) {
    try { const { id } = await upload(f); saveOwnSymbol(btn, { setSymbolId: id }); }
    catch (err) { toast(`Symbol upload failed: ${err.message}`, 'error'); }
  },
  useDefault: (btn) => saveOwnSymbol(btn, {}),
});
placeMenuUnder('#libOwnSymbolMenu', () => libOwnSymbol.button(), 'left');
const libRows = $('#libRows');
// rules and flavor are one line in the table; the cell being edited grows to show all of its text
const fitArea = (el) => { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight + 2, 240)}px`; };
libRows.addEventListener('focusin', (e) => { if (e.target.tagName === 'TEXTAREA') fitArea(e.target); });
// Remembered values in the Set code, Language, Artist and Copyright cells: attached when a cell first gets the focus
// (rows are drawn again often). Picking one saves the cell, like typing it and pressing Enter.
libRows.addEventListener('focusin', (e) => {
  const el = e.target, k = el.dataset.k?.replace(/^footer\./, '');
  if (el.tagName !== 'INPUT' || !REMEMBERED_FIELDS.includes(k) || rememberedLists.has(el)) return;
  suggestRemembered(el, k, () => commitCell(el)).open();
});
libRows.addEventListener('input', (e) => { if (e.target.tagName === 'TEXTAREA') fitArea(e.target); });
libRows.addEventListener('focusout', (e) => { if (e.target.tagName === 'TEXTAREA') { e.target.style.height = ''; e.target.scrollTop = 0; } });
libRows.addEventListener('change', (e) => { if (e.target.dataset.k && !e.target.dataset.hold) commitCell(e.target); });
// a cell left after the Set symbol picker held it: saved now (its change event already went by)
libRows.addEventListener('focusout', (e) => { if (e.target.dataset.k && !e.target.dataset.hold && e.target.tagName === 'INPUT') commitCell(e.target); });
libRows.addEventListener('input', (e) => { if (e.target.dataset.k === 'footer.set') showCellSlot(e.target); });
// The Set symbol slot in a Set code cell assigns, changes or removes the Assigned symbol of the code the cell holds, typed
// or saved. That isn't an edit of the card: the click doesn't take the focus from the code, and the cell doesn't save
// while the picker has the focus (it saves when it is left after the picker closes, as usual).
libRows.addEventListener('mousedown', (e) => { if (e.target.closest('.set-slot')) e.preventDefault(); });
libRows.addEventListener('click', async (e) => {
  const input = e.target.closest('.c-set .set-slot')?.closest('.set-code-box').querySelector('input');
  if (!input) return;
  input.dataset.hold = '1';
  try { await changeAssignment(input.value); } finally { delete input.dataset.hold; }
});
libRows.addEventListener('keydown', (e) => {
  const el = e.target;
  if (!el.dataset.k || e.defaultPrevented) return; // a key a suggestion list used
  if (e.key === 'Escape') { // undo this cell's typing instead of closing the dialog
    e.preventDefault(); e.stopPropagation();
    const c = libCards.find((x) => x.id === el.closest('tr').dataset.id);
    if (c) el.value = cellValue(c, el.dataset.k);
    if (el.dataset.k === 'footer.set') showCellSlot(el);
    el.blur();
  } else if (e.key === 'Enter' && el.tagName !== 'SELECT' && !(el.tagName === 'TEXTAREA' && e.shiftKey)) { e.preventDefault(); el.blur(); }
});
libRows.addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-id]');
  if (!tr) return;
  const id = tr.dataset.id;
  if (e.target.closest('[data-del]')) return deleteCards([id]).catch((err) => toast(err.message, 'error'));
  if (e.target.closest('[data-open]')) return loadCard(id).catch((err) => toast(err.message, 'error'));
  const chk = e.target.closest('.row-check');
  if (!chk) return;
  const ids = [...libRows.querySelectorAll('tr[data-id]')].map((r) => r.dataset.id);
  if (e.shiftKey && libAnchor.id && ids.includes(libAnchor.id)) {
    const a = ids.indexOf(libAnchor.id), b = ids.indexOf(id);
    for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) libSelected[chk.checked ? 'add' : 'delete'](x);
  } else libSelected[chk.checked ? 'add' : 'delete'](id);
  libAnchor.id = id; libSelecting = true;
  updateLibSel();
});
$('#libTableAll').addEventListener('change', (e) => { selectShown(e.target.checked); libSelecting = true; updateLibSel(); });
$('#libTable thead').addEventListener('click', (e) => {
  const key = e.target.closest('th[data-sort]')?.dataset.sort;
  if (!key) return;
  libSort = { key, dir: libSort.key === key ? -libSort.dir : key === 'updated' ? -1 : 1 };
  saveSetting('libSort', libSort);
  renderLib();
});
$('#libSortSel').addEventListener('change', (e) => {
  const [key, dir] = e.target.value.split(':');
  libSort = { key, dir: Number(dir) };
  saveSetting('libSort', libSort);
  renderLib();
});
lib.addEventListener('close', () => { if (libSelecting && !libSelected.size) libSelecting = false; });
$('#btnLibClose').addEventListener('click', () => lib.close());
$('#btnLibZip').addEventListener('click', async (e) => {
  const btn = e.currentTarget; btn.disabled = true;
  try {
    const all = await (await api('/api/cards')).json();
    if (!all.length) return toast('No saved cards yet', 'error');
    const cards = await askAboutStale(all);
    if (!cards) return;
    await downloadZip(cards.map((c) => c.id), `cards-${stamp()}.zip`);
  } catch (err) { toast(`Download failed: ${err.message}`, 'error'); }
  finally { btn.disabled = false; }
});

/** After cards were changed outside the editor: the card in the editor picks up the change unless it has unsaved edits. */
async function refreshEditor(ids) {
  if (!state.id || !ids.includes(state.id)) return;
  if (isDirty()) return toast('The card in the editor has unsaved changes, so it still shows the old values', 'error');
  const { card } = await (await api(`/api/cards/${state.id}`)).json();
  state.card = { ...BLANK(), ...card, footer: { ...BLANK().footer, ...card.footer } }; markClean();
  fillForm(); saveDraft(); render();
}

/**
 * Save changes to many cards (Bulk Edit, CSV import): each is saved at once, without rendering, and the server queues
 * it for the background re-render job. The library then shows the new data, the old images tagged "Re-rendering…".
 * items: [{id, name, patch}]. Ends with a toast: how many were updated, and the first failure.
 */
async function patchCards(items) {
  const failed = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const { id, name, patch } = items[next++];
      try { await api(`/api/cards/${id}/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }); }
      catch (err) { failed.push(`${name}: ${err.message}`); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(BATCH_JOBS, items.length) }, worker));
  await refreshEditor(items.map((u) => u.id));
  await watchRerender();
  if (lib.open) await openLibrary();
  toast(`Updated ${plural(items.length - failed.length, 'card')}${failed.length ? ` · ${failed.length} failed: ${failed[0]}` : ''}`, failed.length ? 'error' : undefined);
}

// ---------- bulk edit (selected cards) ----------
const bulkDlg = $('#bulkDlg'), bulkForm = $('#bulkForm');
let bulkSymbol = { preset: null, id: null }, bulkTemplate = 'regular';
const bulkOn = (f) => bulkForm.querySelector(`[data-f="${f}"]`).checked;
const tick = (f) => { bulkForm.querySelector(`[data-f="${f}"]`).checked = true; updateBulk(); };
function bulkOrder() { // selected cards in numbering order
  const sel = [...libSelected].map((id) => libCards.find((c) => c.id === id)).filter(Boolean);
  const order = bulkForm.numOrder.value;
  if (order === 'name') return sel.sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }));
  if (order === 'listed') { // as the open view lists them (table sort and filter), then any selected cards it hides
    const shown = shownCards().filter((c) => libSelected.has(c.id)), ids = new Set(shown.map((c) => c.id));
    return [...shown, ...libCards.filter((c) => libSelected.has(c.id) && !ids.has(c.id))];
  }
  return sel;
}
const bulkNumber = (k) => String((Number(bulkForm.numStart.value) || 0) + k).padStart(Math.min(6, Math.max(1, Number(bulkForm.numDigits.value) || 1)), '0');
function updateBulk() {
  const n = libSelected.size, any = [...bulkForm.querySelectorAll('[data-f]')].some((c) => c.checked);
  $('#bulkApply').disabled = !any;
  $('#bulkTitle').textContent = `Edit ${plural(n, 'card')}`;
  const cards = bulkOrder();
  $('#bulkNumPreview').textContent = cards.length ? `${cards[0].name || "Untitled"} → ${bulkNumber(0)}${cards.length > 1 ? ` … ${bulkNumber(cards.length - 1)}` : ''}` : '';
  // the Own symbol to apply; cards in a Set with an Assigned symbol keep showing it, the chosen symbol is saved as
  // their own choice for later (no lock here): the menu's note says how many
  const sv = symbolView(bulkSymbol, 'R');
  const newSet = bulkOn('set') ? bulkForm.set.value : null;
  const assignedN = cards.filter((c) => assignedTo(newSet ?? setCode(c))).length;
  bulkOwnSymbol.show({ url: sv.url, label: sv.label, title: `The Own symbol to give each selected card. Now: ${sv.label}${bulkSymbol.preset ? ", in each card's rarity" : ''}`,
    note: !assignedN ? '' : cards.length === 1 ? 'The card is in a set with an Assigned symbol and keeps showing it. Its Own symbol is saved for when the assignment is removed.'
      : `${assignedN === cards.length ? `All ${assignedN} cards are` : `${assignedN} of ${cards.length} cards are`} in sets with an Assigned symbol and keep showing it. Their Own symbol is saved for when the assignment is removed.`,
    defaultLine: `Show the Default symbol (now: ${defaultTitle()})` });
  setSeg('#bulkTemplate', bulkTemplate);
  showSetSlot($('#btnBulkSetSymbol'), bulkForm.set.value);
}
function openBulk() {
  if (!libSelected.size) return;
  bulkForm.reset(); bulkSymbol = { preset: null, id: null }; bulkTemplate = 'regular';
  bulkForm.year.placeholder = String(new Date().getFullYear());
  updateBulk(); bulkDlg.showModal();
}
// Remembered values: picking one is like typing it (it ticks the field)
for (const k of REMEMBERED_FIELDS) suggestRemembered(bulkForm[k], k);
// typing in a field ticks it
bulkForm.addEventListener('input', (e) => {
  const t = e.target;
  if (t.matches('[data-f]')) return updateBulk();
  const f = { numStart: 'number', numDigits: 'number', numOrder: 'number' }[t.name] || t.name;
  if (bulkForm.querySelector(`[data-f="${f}"]`)) tick(f); else updateBulk();
});
$('#bulkTemplate').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (b) { bulkTemplate = b.dataset.value; tick('template'); } });
// Own symbol: picking any item of the control's menu ticks the field
const bulkOwnSymbol = ownSymbolControl($('#bulkOwnSymbolField'), {
  async choose() {
    const id = await pickSymbol(bulkSymbol.preset, { cards: libSelected.size });
    if (id !== undefined) { bulkSymbol = { preset: id || null, id: null }; tick('symbol'); }
  },
  async upload(f) {
    try { bulkSymbol = { preset: null, id: (await upload(f)).id }; tick('symbol'); } catch (err) { toast(`Symbol upload failed: ${err.message}`, 'error'); }
  },
  useDefault() { bulkSymbol = { preset: null, id: null }; tick('symbol'); },
});
placeMenuUnder('#bulkOwnSymbolMenu', '#btnBulkOwnSymbol', 'left');
// the Set symbol slot in the Set code box: the Assigned symbol of the typed code; assigning it isn't a change to the cards
$('#btnBulkSetSymbol').addEventListener('click', () => changeAssignment(bulkForm.set.value));
$('#bulkCancel').addEventListener('click', () => bulkDlg.close());
$('#bulkApply').addEventListener('click', async () => {
  const cards = bulkOrder();
  const base = {}, footer = {};
  if (bulkOn('template')) base.template = bulkTemplate;
  if (bulkOn('symbol')) { if (bulkSymbol.preset) base.setSymbolPreset = bulkSymbol.preset; else base.setSymbolId = bulkSymbol.id; }
  for (const f of ['set', 'rarity', 'language', 'artist', 'year', 'note', 'copyright']) if (bulkOn(f)) footer[f] = bulkForm[f].value.trim();
  if (bulkOn('holoStamp')) base.holoStamp = bulkForm.holoStamp.value;
  if (bulkOn('rulesScale')) base.rulesScale = Math.min(140, Math.max(60, Number(bulkForm.rulesScale.value) || 100)) / 100;
  const numbered = bulkOn('number');
  bulkDlg.close(); // saved at once, re-rendered in the background: nothing to wait for
  await patchCards(cards.map((c, k) => ({ id: c.id, name: c.name || 'Untitled', patch: { ...base, footer: { ...footer, ...(numbered ? { number: bulkNumber(k) } : {}) } } })));
});
$('#btnLibSelEdit').addEventListener('click', openBulk);

// ---------- art library ----------
const artLib = $('#artLibrary');
let artItems = []; // what the dialog currently shows
let artSelecting = false;
const artSelected = new Set();
function updateArtSel() {
  $('#artGrid').classList.toggle('selecting', artSelecting);
  $('#artSel').hidden = !artSelecting;
  $('#btnArtSelect').hidden = artSelecting;
  const n = artSelected.size;
  $('#artSelCount').textContent = `${n} selected`;
  $('#btnArtSelDel').disabled = $('#btnArtSelZip').disabled = !n;
  { const shown = artShown(); $('#btnArtSelAll').textContent = shown.length && shown.every((i) => artSelected.has(i.id)) ? 'Select none' : 'Select all'; }
  for (const el of $('#artGrid').querySelectorAll('.art-item')) {
    el.classList.toggle('selected', artSelected.has(el.dataset.id));
    el.setAttribute('aria-pressed', artSelecting ? String(artSelected.has(el.dataset.id)) : 'false');
  }
}
async function openArtLibrary() {
  if (!artLib.open) { artSelecting = false; artSelected.clear(); $('#artSearch').value = ''; artLib.showModal(); }
  tips.hint('art-library', '#btnArtAdd', 'Your original art', 'Add the full-resolution art your cards were made from (or drop images here). Imported card images are paired with matching art automatically.');
  $('#artGrid').innerHTML = '<div class="lib-empty">Loading…</div>';
  try {
    let items = await (await api('/api/art')).json();
    const c = state.card;
    let ranked = null;
    if (artPicking && c.sourceId && items.length) { // picking for a card opened from an image: most similar first
      ranked = await (await api('/api/art/match', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: c.sourceId, template: c.sourceTemplate || c.template, name: c.name }) })).json();
      const score = new Map(ranked.map((r) => [r.id, r.score]));
      items = items.map((i) => ({ ...i, score: score.get(i.id) ?? -1 })).sort((a, b) => b.score - a.score);
    }
    artItems = items;
    artRanked = !!ranked;
    $('#artSortSel').querySelector('[value="score:-1"]').hidden = !artRanked; // "Most similar" only when ranked for a card
    $('#artSortSel').value = artRanked ? 'score:-1' : artSort;
    $('#artLibTitle').textContent = artPicking ? 'Choose art' : 'Art library';
    $('#artLibSub').textContent = !artPicking ? ''
      : c.sourceId ? `Sorted by similarity to “${c.name || 'the opened card'}”. Click art to use it on the card (the eye shows it first).`
      : 'Click art to use it on the current card (the eye shows it first).';
    // which saved cards use each art, so the search finds art by card name too
    try { const cards = await (await api('/api/cards')).json(); artUsers = new Map(); for (const k of cards) if (k.artId) artUsers.set(k.artId, [...(artUsers.get(k.artId) || []), k.name || 'Untitled']); } catch { artUsers = new Map(); }
    renderArtGrid();
    for (const id of [...artSelected]) if (!items.some((i) => i.id === id)) artSelected.delete(id);
  } catch (e) { $('#artGrid').innerHTML = `<div class="lib-empty">${esc(e.message)}</div>`; }
  updateArtSel();
}
// Search: every word must appear in the art's name or in the name of a card that uses it.
let artRanked = false, artUsers = new Map();
let artSort = 'added:-1'; // settings.json artSort; picking art for a card opened from an image starts on "Most similar"
const ART_SORT_VALUE = { added: (i) => i.added || '', name: (i) => i.name || '', size: (i) => (i.width || 0) * (i.height || 0), score: (i) => i.score ?? -1 };
const artShown = () => {
  const words = $('#artSearch').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = words.length ? artItems.filter((i) => { const hay = [i.name, ...(artUsers.get(i.id) || [])].join(' ').toLowerCase(); return words.every((w) => hay.includes(w)); }) : [...artItems];
  const [key, d] = $('#artSortSel').value.split(':'), dir = Number(d), val = ART_SORT_VALUE[key] || ART_SORT_VALUE.added;
  return list.sort((a, b) => { const x = val(a), y = val(b); return dir * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' })); });
};
function renderArtGrid() {
  const c = state.card, items = artShown(), q = $('#artSearch').value.trim();
  $('#artGrid').innerHTML = items.length ? items.map((i, k) => {
    const best = artRanked && !q && k === 0 && i.score >= 0.5 && $('#artSortSel').value === 'score:-1', users = artUsers.get(i.id) || [];
    return `
      <div class="lib-item art-item${i.id === c.artId ? ' current' : ''}" role="button" tabindex="0" data-id="${i.id}">
        <img src="${i.thumb}" alt="" loading="lazy">
        <span class="check" aria-hidden="true">✓</span>
        ${artRanked ? `<span class="score${best ? ' best' : ''}">${best ? 'Best match · ' : ''}${Math.max(0, Math.round(i.score * 100))}% similar</span>` : ''}
        <span class="name">${esc(i.name)}</span>
        <span class="when" title="${esc(users.join(', '))}">${i.width}×${i.height}${i.id === c.artId ? ' · on this card' : users.length ? ` · ${esc(users[0])}${users.length > 1 ? ` +${users.length - 1}` : ''}` : ''}</span>
        ${artPicking ? `<button class="view" data-view="${i.id}" aria-label="Show ${esc(i.name)}" title="Show the art">${EYE_ICON}</button>` : ''}
        <button class="del" data-del="${i.id}" aria-label="Remove ${esc(i.name)} from the art library" title="Remove from art library">✕</button>
      </div>`; }).join('')
    : artItems.length ? `<div class="lib-empty">No art matches “${esc(q)}”. The search looks at art names and the names of cards that use the art.</div>`
    : '<div class="lib-empty">No art yet. Use <b>Add art</b> or drop images here — the original, full-resolution art your cards were made from.</div>';
  updateArtSel();
}
$('#artSearch').addEventListener('input', renderArtGrid);
$('#artSortSel').addEventListener('change', (e) => {
  if (e.target.value !== 'score:-1') { artSort = e.target.value; saveSetting('artSort', artSort); }
  renderArtGrid();
});
$('#artSearch').addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.target.value = ''; renderArtGrid(); } });

// Delete art. Without a prompt when no card uses it; otherwise a modal lists the cards that do.
async function deleteArt(ids) {
  const cards = await (await api('/api/cards')).json();
  const users = cards.filter((c) => ids.includes(c.artId)).map((c) => c.name || 'Untitled');
  if (state.card.artId && ids.includes(state.card.artId) && !cards.some((c) => c.id === state.id && c.artId === state.card.artId))
    users.unshift(`${state.card.name || 'Untitled'} (in the editor)`);
  const names = ids.map((id) => artItems.find((i) => i.id === id)?.name || 'image');
  const what = ids.length === 1 ? `“${names[0]}”` : `${ids.length} images`;
  if (users.length) {
    const ok = await confirmModal({
      title: `Delete ${what}?`,
      body: `${ids.length === 1 ? 'This art is' : 'Some of this art is'} used on ${plural(users.length, 'card')}:${nameList(users)}
        <p>Those cards keep their art, but it is removed from the library: you can't pick it again or pair new cards with it.</p>`,
    });
    if (!ok) return;
  }
  await Promise.all(ids.map((id) => api(`/api/art/${id}`, { method: 'DELETE' })));
  for (const id of ids) artSelected.delete(id);
  toast(`Deleted ${what}`);
  return openArtLibrary();
}
// Bulk add: art files are added a few at a time, then every saved card opened from a card image that still has
// no art (and the card in the editor) is matched against the library and re-rendered with what was found.
const ART_JOBS = 3;
const JOB_STEP = { queued: 'Waiting', upload: 'Adding…', added: 'Added', dup: 'Already in library', error: 'Failed', pair: 'Looking for art…', paired: 'Art paired', nomatch: 'No match' };
const JOB_OK = new Set(['added', 'paired']);
let artJobs = [], artQueue = [], artRun = null, artPhase = '';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function updateJobRow(r) {
  const busy = r.status === 'upload' || r.status === 'pair';
  r.el.className = `batch-row job ${r.kind} ${JOB_OK.has(r.status) ? 'ok' : r.status === 'error' ? 'error' : ''}`;
  r.el.innerHTML = `<img src="${r.img}" alt="">
    <span class="title"><b>${esc(r.title)}</b><small>${esc(r.sub || '')}</small></span>
    <span class="badges">${r.badge ? `<span class="badge${JOB_OK.has(r.status) ? ' ok' : ''}">${esc(r.badge)}</span>` : ''}</span>
    <span class="state">${busy ? '<span class="spin"></span>' : ''}${esc(r.status === 'error' ? `Failed: ${r.error}` : JOB_STEP[r.status])}</span>`;
}
function addJobRow(r) { r.el = document.createElement('div'); artJobs.push(r); updateJobRow(r); $('#artJobList').appendChild(r.el); $('#artJobs').hidden = false; return r; }
function updateArtProgress() {
  const finished = artJobs.filter((r) => !['queued', 'upload', 'pair'].includes(r.status)).length;
  $('#artBar').style.width = `${artJobs.length ? (finished / artJobs.length) * 100 : 0}%`;
  const n = (s) => artJobs.filter((r) => r.status === s).length;
  const summary = [n('added') && `${n('added')} added`, n('dup') && `${n('dup')} already in library`, n('error') && `${n('error')} failed`,
    (n('paired') || n('nomatch')) && `${plural(n('paired'), 'card')} paired, ${n('nomatch')} without a match`].filter(Boolean).join(' · ');
  $('#artCount').textContent = artPhase ? `${artPhase} ${summary ? `(${summary})` : ''}` : summary || '';
}
function addArtFiles(files) {
  files = [...files].filter((f) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|avif|gif)$/i.test(f.name));
  if (!files.length) return;
  if (!artLib.open) artLib.showModal();
  for (const file of files) artQueue.push(addJobRow({ kind: 'art', file, title: file.name, img: URL.createObjectURL(file), status: 'queued' }));
  updateArtProgress();
  startArtRun();
}
function startArtRun() { // files dropped while pairing wait for the next run
  if (artRun || !artQueue.length) return;
  artRun = runArtJobs().catch((e) => toast(e.message, 'error')).finally(() => { artRun = null; artPhase = ''; updateArtProgress(); startArtRun(); });
}
async function runArtJobs() {
  let added = 0;
  const total = () => artJobs.filter((r) => r.kind === 'art').length;
  const worker = async () => {
    while (artQueue.length) {
      const r = artQueue.shift();
      r.status = 'upload'; updateJobRow(r);
      artPhase = `Adding art ${total() - artQueue.length} of ${total()}…`; updateArtProgress();
      try {
        const item = await addToArtLibrary(r.file);
        Object.assign(r, { status: item.duplicate ? 'dup' : 'added', sub: `${item.width}×${item.height}${item.duplicate ? ` · same file as “${item.name}”` : ''}` });
        if (!item.duplicate) added++;
      } catch (e) { r.status = 'error'; r.error = e.message; }
      updateJobRow(r); updateArtProgress();
    }
  };
  await Promise.all(Array.from({ length: ART_JOBS }, worker));
  openArtLibrary();
  if (!added) { toast('No new art added', artJobs.some((r) => r.status === 'error') ? 'error' : ''); return; }

  // the card in the editor (not saved, or with unsaved changes): pair it in place
  const c = state.card;
  let paired = 0, tried = 0;
  if (c.sourceId && (!c.artId || c.artId === c.cropId)) {
    tried++;
    const r = addJobRow({ kind: 'card', title: c.name || 'Card in the editor', sub: 'open in the editor', img: $('#imgNew').src, status: 'pair' });
    artPhase = 'Looking for the open card\'s art…'; updateArtProgress();
    try {
      const { art } = await (await api('/api/art/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: c.sourceId, template: c.sourceTemplate || c.template, name: c.name }) })).json();
      if (art) { state.artNote = pairedNote(art); useArt(art); showNotes(); paired++; }
      Object.assign(r, { status: art ? 'paired' : 'nomatch', badge: art?.name });
    } catch (e) { r.status = 'error'; r.error = e.message; }
    updateJobRow(r); updateArtProgress();
  }
  // saved cards without art: matched and re-saved on the server
  const cards = (await (await api('/api/cards')).json()).filter((x) => x.needsArt && x.id !== state.id);
  for (const [k, sc] of cards.entries()) {
    tried++;
    const r = addJobRow({ kind: 'card', title: sc.name || 'Untitled', sub: sc.type || 'saved card', img: `${sc.thumb}?v=${encodeURIComponent(sc.updated)}`, status: 'pair' });
    artPhase = `Pairing saved cards ${k + 1} of ${cards.length}…`; updateArtProgress();
    try {
      const { art } = await (await api(`/api/cards/${sc.id}/pair`, { method: 'POST' })).json();
      Object.assign(r, { status: art ? 'paired' : 'nomatch', badge: art?.name });
      if (art) {
        paired++;
        r.img = `/api/cards/${sc.id}/thumb?v=${Date.now()}`;
        const b = batch.find((x) => x.id === sc.id); // keep the Batch list in step
        if (b) {
          Object.assign(b.card, { artId: art.id, artName: art.name, artInfo: { width: art.width, height: art.height }, artMode: 'match', ...NO_ADJUST });
          Object.assign(b, { art, artNote: pairedNote(art), updated: Date.now() }); updateRow(b); updateBatchUI();
        }
      }
    } catch (e) { r.status = 'error'; r.error = e.message; }
    updateJobRow(r); updateArtProgress();
  }
  toast(`Added ${plural(added, 'image')}${tried ? ` · paired ${paired} of ${plural(tried, 'card')} without art` : ''}`);
}
$('#btnArtJobsHide').addEventListener('click', () => {
  if (artRun) return toast('Still working — the list can be hidden when it finishes');
  for (const r of artJobs) if (r.kind === 'art') URL.revokeObjectURL(r.img);
  artJobs = []; $('#artJobList').innerHTML = ''; $('#artJobs').hidden = true;
});
$('#artGrid').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (del) { e.stopPropagation(); return deleteArt([del.dataset.del]).catch((err) => toast(err.message, 'error')); }
  const item = e.target.closest('.art-item');
  if (!item) return;
  if (artSelecting || e.shiftKey) { if (!artSelecting) { artSelecting = true; artAnchor.id = null; } clickSelect(e, $('#artGrid'), artSelected, artAnchor); return updateArtSel(); }
  const art = artItems.find((i) => i.id === item.dataset.id);
  if (!art) return;
  if (!artPicking || e.target.closest('[data-view]')) return openArtViewer(art.id); // browsing: show it
  useArtFromLibrary(art);
});
function useArtFromLibrary(art) { state.artNote = ''; useArt(art); showNotes(); artViewer.close(); artLib.close(); toast(`Using ${art.name}`); }

// ---------- art viewer: the full picture, with rename / download / use / delete ----------
const artViewer = $('#artViewer');
const EYE_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="2.1" fill="currentColor"/></svg>';
let viewing = null; // id of the art shown
function openArtViewer(id) {
  const art = artItems.find((i) => i.id === id);
  if (!art) return;
  viewing = id;
  const users = artUsers.get(id) || [], shown = artShown(), k = shown.findIndex((i) => i.id === id);
  $('#avName').textContent = art.name; $('#avName').hidden = false; $('#avNameInput').hidden = true;
  $('#avImg').src = art.url || `/api/file/${art.id}`; $('#avImg').alt = art.name;
  $('#avInfo').textContent = [`${art.width}×${art.height} px`, art.added && `added ${new Date(art.added).toLocaleDateString()}`,
    users.length ? `used by ${[...new Set(users)].map((n) => { const k = users.filter((x) => x === n).length; return k > 1 ? `${n} (${k} cards)` : n; }).join(', ')}` : 'not used by any saved card', id === state.card.artId ? 'on the card in the editor' : ''].filter(Boolean).join(' · ');
  $('#avUse').classList.toggle('primary', artPicking);
  $('#avUse').textContent = id === state.card.artId ? 'On the current card' : 'Use on current card';
  $('#avUse').disabled = id === state.card.artId;
  $('#avPrev').disabled = k <= 0; $('#avNext').disabled = k < 0 || k >= shown.length - 1;
  if (!artViewer.open) artViewer.showModal();
}
const stepViewer = (d) => { const shown = artShown(), k = shown.findIndex((i) => i.id === viewing); if (shown[k + d]) openArtViewer(shown[k + d].id); };
$('#avPrev').addEventListener('click', () => stepViewer(-1));
$('#avNext').addEventListener('click', () => stepViewer(1));
$('#avClose').addEventListener('click', () => artViewer.close());
artViewer.addEventListener('keydown', (e) => {
  if (e.target === $('#avNameInput')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); stepViewer(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); stepViewer(1); }
});
$('#avDownload').addEventListener('click', () => saveAs(`/api/art/${encodeURIComponent(viewing)}/download`));
$('#avUse').addEventListener('click', () => { const art = artItems.find((i) => i.id === viewing); if (art) useArtFromLibrary(art); });
$('#avDelete').addEventListener('click', async () => {
  const id = viewing;
  try { await deleteArt([id]); } catch (err) { return toast(err.message, 'error'); }
  if (!artItems.some((i) => i.id === id)) artViewer.close();
});
// rename in place: the title turns into a field; Enter saves, Esc cancels
$('#avRename').addEventListener('click', () => {
  const inp = $('#avNameInput');
  inp.value = $('#avName').textContent; $('#avName').hidden = true; inp.hidden = false; inp.focus(); inp.select();
});
async function finishRename(save) {
  const inp = $('#avNameInput'), id = viewing;
  if (inp.hidden) return;
  inp.hidden = true; $('#avName').hidden = false;
  const name = inp.value.trim(), art = artItems.find((i) => i.id === id);
  if (!save || !art || !name || name === art.name) return;
  try {
    const item = await (await api(`/api/art/${encodeURIComponent(id)}/rename`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })).json();
    art.name = item.name;
    if (state.card.artId === id) { const clean = !isDirty(); state.card.artName = item.name; if (clean) markClean(); updateArtUI(); saveDraft(); } // the server updated saved cards
    renderArtGrid(); openArtViewer(id);
    toast(`Renamed to “${item.name}”`);
  } catch (err) { toast(`Couldn't rename: ${err.message}`, 'error'); }
}
$('#avNameInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); finishRename(true); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishRename(false); }
});
$('#avNameInput').addEventListener('blur', () => finishRename(true));
$('#artGrid').addEventListener('keydown', (e) => { const item = e.target.closest('.art-item'); if (item && (e.key === 'Enter' || (artSelecting && e.key === ' '))) { e.preventDefault(); item.click(); } });
$('#btnArtSelect').addEventListener('click', () => { artSelecting = true; updateArtSel(); });
$('#btnArtSelDone').addEventListener('click', () => { artSelecting = false; artSelected.clear(); artAnchor.id = null; updateArtSel(); });
$('#btnArtSelAll').addEventListener('click', () => { // the art the search shows
  const shown = artShown(), all = shown.length && shown.every((i) => artSelected.has(i.id));
  for (const i of shown) all ? artSelected.delete(i.id) : artSelected.add(i.id);
  updateArtSel();
});
$('#btnArtSelDel').addEventListener('click', () => deleteArt([...artSelected]).catch((err) => toast(err.message, 'error')));
// One piece of art downloads as its original file (original name); several as a ZIP.
$('#btnArtSelZip').addEventListener('click', async (e) => {
  const btn = e.currentTarget, ids = artItems.filter((i) => artSelected.has(i.id)).map((i) => i.id);
  if (!ids.length) return;
  btn.disabled = true;
  try {
    if (ids.length === 1) saveAs(`/api/art/${encodeURIComponent(ids[0])}/download`);
    else { await downloadZip(ids, `art-${stamp()}.zip`, '/api/art/zip'); toast(`Downloading ${plural(ids.length, 'art file')}`); }
  } catch (err) { toast(`Download failed: ${err.message}`, 'error'); }
  finally { btn.disabled = !artSelected.size; }
});
// Opened from the top bar the art library is for browsing (click shows the art); from the editor it picks art for the card.
let artPicking = false;
$('#btnArtLibrary').addEventListener('click', () => { if (!artLib.open) artPicking = false; openArtLibrary(); });
$('#btnArtLib').addEventListener('click', () => { if (!artLib.open) artPicking = true; openArtLibrary(); });
$('#btnArtLibClose').addEventListener('click', () => artLib.close());
$('#btnArtAdd').addEventListener('click', () => $('#fileArtLib').click());
$('#fileArtLib').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; addArtFiles(f); });
const artDrop = $('#artLibDrop');
let artDragDepth = 0;
artDrop.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { artDragDepth++; artDrop.classList.add('dragging'); } });
artDrop.addEventListener('dragleave', () => { if (--artDragDepth <= 0) { artDragDepth = 0; artDrop.classList.remove('dragging'); } });
artDrop.addEventListener('dragover', (e) => e.preventDefault());
artDrop.addEventListener('drop', (e) => { e.preventDefault(); artDragDepth = 0; artDrop.classList.remove('dragging'); addArtFiles(e.dataTransfer.files); });

// ---------- batch: many card images -> read, pair art, render, save ----------
const batchDlg = $('#batch');
const BATCH_JOBS = 3; // cards in flight at once (the server queues OCR and renders on its own workers)
const STEP = { queued: 'Waiting', upload: 'Uploading…', read: 'Reading text…', render: 'Rendering…', pair: 'Looking for art…', done: 'Saved', error: 'Failed' };
const BUSY = new Set(['upload', 'read', 'render', 'pair']);
let batch = []; // { file, fileName, status, error, sourceId, id, card, warnings, art, artNote, updated, el, srcUrl }
let batchRunning = 0;

function updateRow(b) {
  const el = b.el, c = b.card;
  el.className = `batch-row ${b.status}`;
  el.title = b.status === 'done' ? 'Open in the editor' : '';
  const badges = b.status === 'done' ? [
    b.art ? `<span class="badge ok" title="${esc(b.art.name)}">art paired</span>` : '<span class="badge" title="No matching art in the art library">no art</span>',
    b.warnings?.length ? `<button type="button" class="badge warn" data-warnings title="Show the warnings">${b.warnings.length} warning${b.warnings.length === 1 ? '' : 's'}</button>` : '',
  ].join('') : '';
  el.innerHTML = `
    <img src="${b.srcUrl}" alt="">
    ${b.id ? `<img src="/api/cards/${b.id}/thumb?v=${b.updated}" alt="">` : '<span class="ph"></span>'}
    <span class="title"><b>${esc(c?.name || b.fileName)}</b><small>${esc(c ? `${b.fileName}${c.type ? ` · ${c.type}` : ''}` : b.fileName)}</small></span>
    <span class="badges">${badges}</span>
    <span class="state">${BUSY.has(b.status) ? '<span class="spin"></span>' : ''}${esc(b.status === 'error' ? `Failed: ${b.error}` : STEP[b.status])}</span>`;
}
function updateBatchUI() {
  const total = batch.length, done = batch.filter((b) => b.status === 'done').length, failed = batch.filter((b) => b.status === 'error').length;
  const busy = batch.some((b) => b.status === 'queued' || BUSY.has(b.status));
  $('#batchProgress').hidden = !total;
  $('#batchBar').style.width = `${total ? ((done + failed) / total) * 100 : 0}%`;
  $('#batchCount').textContent = `${done} of ${total} saved${failed ? ` · ${failed} failed` : ''}${busy ? '' : ' · finished'}`;
  $('#btnBatchZip').disabled = !done;
  $('#btnBatchRetry').hidden = !failed;
  $('#btnBatchRepair').hidden = busy || !batch.some((b) => b.status === 'done' && !b.art);
  const chip = $('#btnBatch'); chip.hidden = !total;
  chip.textContent = busy ? `Batch ${done + failed}/${total}` : `Batch ✓ ${done}/${total}`;
  if (!total) $('#batchList').innerHTML = '<div class="lib-empty">No cards yet. Use <b>Add card images…</b> or drop images here.</div>';
}
const saveCard = async (id, card) => (await api('/api/cards', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, card }) })).json();
async function processItem(b) {
  const step = (s) => { b.status = s; updateRow(b); };
  if (!b.sourceId) { step('upload'); b.sourceId = (await upload(b.file)).id; }
  step('read');
  const r = await extract(b.sourceId);
  const { card, artNote } = cardFromExtract(r);
  Object.assign(b, { card, artNote, art: r.art, warnings: r.warnings });
  step('render');
  const saved = await saveCard(b.id, card);
  b.id = saved.id;
  // a name squeezed beside the mana cost is worth a look, like text recognition warnings
  b.warnings = [...(b.warnings || []), ...(saved.notes || []).filter((n) => n.startsWith('The name is shrunk'))];
  b.updated = Date.now();
}
function pump() {
  while (batchRunning < BATCH_JOBS) {
    const b = batch.find((x) => x.status === 'queued');
    if (!b) break;
    batchRunning++; b.status = 'upload';
    processItem(b)
      .then(() => { b.status = 'done'; b.error = null; })
      .catch((e) => { b.status = 'error'; b.error = e.message; })
      .finally(() => {
        batchRunning--; updateRow(b); updateBatchUI(); pump();
        if (!batchRunning && !batch.some((x) => x.status === 'queued')) {
          const done = batch.filter((x) => x.status === 'done').length, failed = batch.filter((x) => x.status === 'error').length;
          toast(`Batch finished: ${done} card${done === 1 ? '' : 's'} saved${failed ? `, ${failed} failed` : ''}`, failed ? 'error' : '');
        }
      });
  }
  updateBatchUI();
}
function addBatchFiles(files) {
  if (!config.ocr) return toast('Text recognition is not available (OCR helper not built).', 'error');
  files = [...files].filter((f) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|avif|gif)$/i.test(f.name));
  if (!batchDlg.open) batchDlg.showModal();
  batchTip();
  if (!files.length) return;
  if (!batch.length) $('#batchList').innerHTML = '';
  for (const file of files) {
    const b = { file, fileName: file.name, status: 'queued', srcUrl: URL.createObjectURL(file), el: document.createElement('div') };
    batch.push(b); updateRow(b); $('#batchList').appendChild(b.el);
  }
  pump();
}
async function repairArt() {
  const missing = batch.filter((b) => b.status === 'done' && !b.art);
  let paired = 0;
  for (const b of missing) {
    b.status = 'pair'; updateRow(b);
    try {
      const c = b.card;
      const { art } = await (await api('/api/art/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: c.sourceId, template: c.sourceTemplate || c.template, name: c.name }) })).json();
      if (art) {
        Object.assign(c, { artId: art.id, artName: art.name, artInfo: { width: art.width, height: art.height }, artMode: 'match', ...NO_ADJUST });
        b.status = 'render'; updateRow(b);
        await saveCard(b.id, c);
        Object.assign(b, { art, artNote: pairedNote(art), updated: Date.now() });
        paired++;
      }
      b.status = 'done';
    } catch (e) { b.status = 'error'; b.error = e.message; }
    updateRow(b); updateBatchUI();
  }
  toast(paired ? `Paired art for ${paired} of ${missing.length} card${missing.length === 1 ? '' : 's'}` : 'Still no matching art — add the originals to the art library first', paired ? '' : 'error');
}
$('#btnBatch').addEventListener('click', () => { if (!batchDlg.open) batchDlg.showModal(); updateBatchUI(); });
function batchTip() { tips.hint('batch', '#btnBatchAdd', 'Import many cards at once', 'Drop dozens of card images here. Each one is read, paired with art and saved to the card library; open any to check it.'); }
$('#btnBatchClose').addEventListener('click', () => batchDlg.close());
$('#btnBatchAdd').addEventListener('click', () => $('#fileBatch').click());
$('#fileBatch').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; addBatchFiles(f); });
$('#btnBatchRetry').addEventListener('click', () => { for (const b of batch) if (b.status === 'error') { b.status = 'queued'; b.error = null; updateRow(b); } pump(); });
$('#btnBatchRepair').addEventListener('click', async (e) => { e.currentTarget.disabled = true; try { await repairArt(); } finally { e.currentTarget.disabled = false; } });
$('#btnBatchClear').addEventListener('click', () => {
  const queued = batch.filter((b) => b.status === 'queued').length;
  if (queued && !confirm(`Drop the ${queued} card${queued === 1 ? '' : 's'} still waiting? Cards already saved stay in Cards.`)) return;
  for (const b of batch) if (!BUSY.has(b.status)) { URL.revokeObjectURL(b.srcUrl); b.el.remove(); }
  batch = batch.filter((b) => BUSY.has(b.status));
  updateBatchUI();
});
$('#btnBatchZip').addEventListener('click', async (e) => {
  const btn = e.currentTarget; btn.disabled = true;
  try { await downloadZip(batch.filter((b) => b.status === 'done').map((b) => b.id), `batch-${stamp()}.zip`); }
  catch (err) { toast(`Download failed: ${err.message}`, 'error'); }
  finally { btn.disabled = !batch.some((b) => b.status === 'done'); }
});
const openBatchCard = (b) => loadCard(b.id, { warnings: b.warnings || [], artNote: b.artNote }).catch((err) => toast(err.message, 'error'));
$('#batchList').addEventListener('click', (e) => {
  const row = e.target.closest('.batch-row.done');
  const b = row && batch.find((x) => x.el === row);
  if (!b) return;
  if (e.target.closest('[data-warnings]')) { e.stopPropagation(); return showWarnings(b); }
  openBatchCard(b);
});

// Recognition warnings of one batch card, listed in a modal (the badge only shows how many).
const warnDlg = $('#warnDlg');
let warnCard = null;
function showWarnings(b) {
  warnCard = b;
  $('#warnTitle').textContent = `${plural(b.warnings.length, 'warning')} · ${b.card?.name || b.fileName}`;
  $('#warnBody').innerHTML = `<p>Text recognition flagged these; check them in the editor.</p>
    <ul class="warn-list">${b.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
    <p class="file">${esc(b.fileName)}</p>`;
  warnDlg.showModal();
  $('#warnClose').focus();
}
$('#warnClose').addEventListener('click', () => warnDlg.close());
$('#warnOpen').addEventListener('click', () => { warnDlg.close(); if (warnCard) openBatchCard(warnCard); });
const batchDrop = $('#batchDrop');
let batchDragDepth = 0;
batchDrop.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { batchDragDepth++; batchDrop.classList.add('dragging'); } });
batchDrop.addEventListener('dragleave', () => { if (--batchDragDepth <= 0) { batchDragDepth = 0; batchDrop.classList.remove('dragging'); } });
batchDrop.addEventListener('dragover', (e) => e.preventDefault());
batchDrop.addEventListener('drop', (e) => { e.preventDefault(); batchDragDepth = 0; batchDrop.classList.remove('dragging'); addBatchFiles(e.dataTransfer.files); });
window.addEventListener('beforeunload', (e) => { if (batchRunning || artRun) e.preventDefault(); });

// New cards: random values or blank (the More menu)
$('#optRandomNew').addEventListener('change', (e) => {
  randomNew = e.target.checked;
  saveSetting('randomNewCard', randomNew);
  toast(randomNew ? 'New cards start with random values' : 'New cards start blank');
});

// ---------- tips and the tour (ui/tips.js) ----------
const TOUR = [
  { anchor: '#templateSeg', title: 'Pick a frame', text: 'Regular, Borderless or Token. The card on the right follows every change.' },
  { anchor: '[name=name]', title: 'Write the card', text: 'Name, mana cost, type line, rules and flavor text: the preview updates as you type.' },
  { anchor: '#manaPalette', title: 'Symbols', text: 'Click a symbol to add it; <b>All symbols</b> shows every one. The rules text has its own row and <b>Text codes…</b>.' },
  { anchor: '#figNew', title: 'Live preview', text: 'The card at print size. Drop a card image here to turn it into an editable card.' },
  { anchor: '#btnNew', title: 'New card', text: 'Start a fresh card, with random values unless you turn them off in the settings.' },
  { anchor: '#btnOpen', title: 'Import card image', text: 'Make editable cards from images of existing ones: the text is read and the art paired from your art library.' },
  { anchor: '.btn-group[aria-label="Libraries"]', title: 'Your libraries', text: '<b>Cards</b> keeps your saved cards (grid or table, bulk edit, CSV). <b>Art library</b> keeps original art to pair with cards.' },
  { anchor: '#btnSave', title: 'Save and download', text: '<b>Save</b> (Ctrl+S) keeps the card in the card library; the badge by its name tells if it is saved. <b>Download PNG</b> exports it.' },
  { anchor: '#btnHistory', title: 'Edit history', text: 'Every change to the card is kept: click to step back to any of them, or press Ctrl+Z.' },
  { anchor: '#btnMore', title: 'Settings', text: 'Preferences, export and import, the text codes, tips on or off, and this tour again.' },
];
function startTour() {
  for (const d of document.querySelectorAll('dialog[open]')) d.close(); // the tour shows the editor
  if ($('#moreMenu').matches(':popover-open')) $('#moreMenu').hidePopover();
  setTimeout(() => tips.tour(TOUR), 150);
}
$('#menuTour').addEventListener('click', startTour);
$('#optTips').addEventListener('change', (e) => { tips.setOff(!e.target.checked); toast(e.target.checked ? 'Tips are on' : 'Tips are off'); });
$('#menuTipsReset').addEventListener('click', () => { $('#moreMenu').hidePopover(); tips.reset(); tips.setOff(false); $('#optTips').checked = true; toast('Tips will show again as you meet each feature'); });

// ---------- library windows: a click outside closes them, like Esc ----------
// Only when the press also started outside (a text selection dragged out of the window doesn't close it). Goes through
// the dialog's cancel event, so a window that is busy (or resolves a choice on cancel) handles it as it does Esc.
for (const dlg of document.querySelectorAll('dialog.library')) {
  const outside = (e) => { const r = dlg.getBoundingClientRect(); return e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
  let pressedOutside = false;
  dlg.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
  dlg.addEventListener('click', (e) => {
    if (!pressedOutside || !outside(e)) return;
    pressedOutside = false;
    if (dlg.dispatchEvent(new Event('cancel', { cancelable: true }))) dlg.close();
  });
}

// ---------- dock: progress and notes at the bottom right ----------
// One stack (#dock) for the update note, the print sheets' progress and the re-rendering; each part is shown by its own
// code (hidden attribute), then syncDock() shows the dock when anything in it is visible, over any open dialog.
// While a modal dialog is open everything outside it is inert, so the dock lives inside the topmost open dialog (it
// still shows at the bottom right of the window: a popover is in the top layer, outside the dialog's box).
const modalStack = []; // open modal dialogs, last opened last
// While a window is open the jobs' cards would cover its buttons: they collapse to their one-line rows (side by side)
// and come back when the last window closes. Show opens a card anyway, until then (dockOpened).
const dockOpened = new Set(); // 'print' | 'rerender': shown on purpose although a window is open
const dockCollapsed = (job) => modalStack.length > 0 && !dockOpened.has(job);
let updateNoteWanted = false; // the update note waits while a window is open
function refreshDock() { // a window opened or closed: every part redraws with the collapse state
  if (!modalStack.length) dockOpened.clear();
  $('#dock').classList.toggle('in-window', modalStack.length > 0);
  $('#updateNote').hidden = !updateNoteWanted || modalStack.length > 0;
  if (printJob?.last) showPrintBanner(printJob.last);
  if (rerenderLastJob?.running) showRerenderPill(rerenderLastJob);
  syncDock();
}
function syncDock() {
  const dock = $('#dock'), any = [...dock.children].some((c) => !c.hidden);
  if (!any) { if (dock.matches(':popover-open')) dock.hidePopover(); return; }
  const home = modalStack.at(-1) || document.body;
  if (dock.parentElement !== home) { if (dock.matches(':popover-open')) dock.hidePopover(); home.append(dock); }
  if (!dock.matches(':popover-open')) dock.showPopover(); // shown after the dialog: on top of it
}
new MutationObserver((records) => { // a dialog opened or closed: the dock follows
  let changed = false;
  for (const { target: d } of records) {
    if (d.tagName !== 'DIALOG') continue;
    const i = modalStack.indexOf(d);
    if (d.open && d.matches(':modal')) { if (i < 0) { modalStack.push(d); changed = true; } }
    else if (i >= 0) { modalStack.splice(i, 1); changed = true; }
  }
  if (changed) refreshDock();
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });

// ---------- version ----------
// The page knows its version (CLIENT_VERSION); the server tells its own in /api/config. They differ when the app was
// updated while this page stayed open (a browser tab): then a note offers to reload. Checked at start and whenever
// the window comes back into view.
let updateDismissed = null, updateOffered = null; // server versions the user said "Later" to / was offered
$('#menuVersion').textContent = `Card Studio ${CLIENT_VERSION === 'dev' ? 'development version' : `v${CLIENT_VERSION}`}`;
function checkVersion(server) {
  if (!server || CLIENT_VERSION === 'dev' || server === CLIENT_VERSION || server === updateDismissed) return;
  updateOffered = server;
  $('#updateNoteText').textContent = `to v${server}. This page is still v${CLIENT_VERSION}: reload to use the new version.`;
  updateNoteWanted = true; refreshDock();
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  try { checkVersion((await (await fetch('/api/config')).json()).version); } catch {} // server gone: nothing to compare
});
$('#btnUpdateReload').addEventListener('click', async () => { if (await confirmLeave('reloading the page')) location.reload(); });
$('#btnUpdateLater').addEventListener('click', () => { updateDismissed = updateOffered; updateNoteWanted = false; refreshDock(); });

// ---------- re-render cards after an update ----------
// Each saved card keeps the version that rendered its image. When this page is a newer version than the one used last
// time (settings lastVersion) and the update changed how cards are drawn (src/render-changes.json), the user is asked
// to re-render the older cards, or it starts by itself with the automatic setting. The server re-renders in the
// background, one card at a time, waiting while the user renders; its progress shows in the dock (bottom right).
let dbLastQuery = '';
let lastVersion = null, autoRerender = false, rerenderTimer = null, rerenderShown = null, rerenderHiddenRun = null; // the run whose pill was hidden
let rerenderLastJob = null; // the latest progress, to redraw it when a window opens or closes
let rerenderAnnounce = new Set(); // runs the user started on purpose (Re-render old cards): their end is announced
/** Redraw the library's tags (and thumbnails) of cards `ids` in place: the table keeps its focus and edits. */
function showCardTags(ids) {
  if (!lib.open) return;
  for (const id of ids) {
    const c = libCards.find((x) => x.id === id);
    if (!c) continue;
    const item = $('#libGrid').querySelector(`.lib-item[data-id="${id}"]`);
    if (item) { item.querySelector('.rr-slot').innerHTML = cardTag(c, { grid: true }); const img = item.querySelector('img'); if (!img.src.endsWith(thumbSrc(c))) img.src = thumbSrc(c); }
    const when = rowEl(id)?.querySelector('.c-when');
    if (when) when.innerHTML = `${new Date(c.updated).toLocaleString()}${cardTag(c)}`;
  }
}
/** The job's queue changed (st.waiting): cards it has finished get their new image and lose the tag. */
async function syncWaiting(st) {
  const now = new Set(st.waiting || []), done = [...rerenderWaiting].filter((id) => !now.has(id)), added = [...now].filter((id) => !rerenderWaiting.has(id));
  rerenderWaiting = now;
  if (!lib.open || (!done.length && !added.length)) return;
  if (done.length) {
    try {
      const fresh = new Map((await (await api('/api/cards')).json()).map((c) => [c.id, c]));
      libCards = libCards.map((c) => (done.includes(c.id) && fresh.has(c.id) ? { ...c, ...fresh.get(c.id) } : c));
    } catch { /* the next poll tries again */ }
  }
  showCardTags([...done, ...added]);
}
function compareVersions(a, b) { // same as src/util/version.js: part by part as numbers; a missing version is older
  if (!a || !b) return (a ? 1 : 0) - (b ? 1 : 0);
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0), pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}
const rerenderStatus = async () => (await api('/api/rerender')).json();
/** Cards (library summaries) whose image a different, older version rendered, or that shows an old symbol: they print
 *  and download that image. */
const staleCards = (cards) => cards.filter((c) => (config.version && c.renderVersion !== config.version) || c.symbolOutdated);
let rerenderWaits = 0, rerenderQuiet = null; // rerenderQuiet: {id, total} of a run made only of a print's cards // print/download flows waiting for their cards: they tell the user themselves
const rerenderPost = async (body) => (await api('/api/rerender', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
/**
 * Re-render these cards (those still old) and wait for them. They go to the front of the queue, even while a
 * background re-render of other cards runs, which carries on afterwards. → the fresh card list
 */
async function rerenderAndWait(ids, onProgress = () => {}, { quiet = false } = {}) { // onProgress(done, total) for the cards asked
  rerenderWaits++;
  try {
    // quiet: the caller shows this progress itself (print). Only when the run is just these cards: a background run of
    // other cards (going already, or added later) keeps its own bar.
    const before = quiet ? await rerenderStatus() : null;
    let st = await rerenderPost({ action: 'start', ids, urgent: true });
    if (quiet && !before.job?.running && st.job?.running) rerenderQuiet = { id: st.job.id, total: st.job.total };
    const total = st.pending || 0;
    while (st.pending) {
      onProgress(total - st.pending, total);
      watchRerender(st);
      await new Promise((r) => setTimeout(r, 600));
      st = await rerenderPost({ action: 'status', ids });
    }
    await watchRerender(); // while still waiting: an ended run isn't announced on its own; one that goes on shows at its next poll
    return await (await api('/api/cards')).json();
  } finally {
    rerenderWaits--;
    if (quiet) rerenderQuiet = null;
  }
}
/** Before downloading cards: if some are old renders, ask. → the card list to use, or null (cancelled). */
function askAboutStale(cards) {
  const old = staleCards(cards);
  if (!old.length) return Promise.resolve(cards);
  $('#staleBody').innerHTML = `<p>${old.length === cards.length ? (old.length === 1 ? 'This card was' : `All ${old.length} cards were`) : `${old.length} of these ${cards.length} cards were`} out of date (made with an older version, or showing an old symbol). Re-render ${old.length === 1 ? 'it' : 'them'} first?</p>${nameList(old.map((c) => c.name || 'Untitled'), 8)}`;
  const dlg = $('#staleDlg');
  dlg.showModal(); $('#staleRerender').focus();
  return new Promise((resolve) => {
    const done = async (choice) => {
      dlg.close(); cleanup();
      if (choice === 'cancel') return resolve(null);
      if (choice === 'asis') return resolve(cards);
      try { const fresh = await rerenderAndWait(old.map((c) => c.id)), byId = new Map(fresh.map((c) => [c.id, c])); resolve(cards.map((c) => byId.get(c.id) || c)); }
      catch (e) { toast(`Re-render failed: ${e.message}`, 'error'); resolve(null); }
    };
    const asIs = () => done('asis'), rer = () => done('rerender'), no = () => done('cancel'), esc_ = (e) => { e.preventDefault(); done('cancel'); };
    const cleanup = () => { $('#staleAsIs').removeEventListener('click', asIs); $('#staleRerender').removeEventListener('click', rer); $('#staleCancel').removeEventListener('click', no); dlg.removeEventListener('cancel', esc_); };
    $('#staleAsIs').addEventListener('click', asIs); $('#staleRerender').addEventListener('click', rer); $('#staleCancel').addEventListener('click', no); dlg.addEventListener('cancel', esc_);
  });
}
async function rerenderOnStart() {
  const st = await rerenderStatus();
  // already going: the page was reloaded, or the server queued cards saved without rendering at start
  if (st.job?.running) watchRerender(st);
  if (CLIENT_VERSION === 'dev') return;
  const newer = compareVersions(CLIENT_VERSION, lastVersion) > 0;
  if (lastVersion !== CLIENT_VERSION) { lastVersion = CLIENT_VERSION; saveSetting('lastVersion', CLIENT_VERSION); }
  if (!newer || !st.outdated || !st.changes.length) return; // nothing new in how cards are drawn: don't bother
  if (autoRerender) return startRerender();
  showRerenderDialog(st);
}
function changesHtml(changes) {
  return changes.length ? `<h3>What changed in how cards are drawn</h3>${changes.map((g) => `<div class="rr-ver">v${esc(g.version)}</div><ul>${g.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`).join('')}`
    : '<p class="muted">No changes to how cards are drawn are listed for these versions, so re-rendering is optional.</p>';
}
/** Why cards are out of date, from the re-render status: "3 cards made with an older version · 2 show an old symbol". */
function outdatedText(st) {
  const { version = st.outdated, symbol = 0, unrendered = 0 } = st.reasons || {};
  return [version && `${plural(version, 'card')} made with an older version${st.since ? ` (v${st.since} or later)` : ''}`,
    unrendered && `${version ? unrendered : plural(unrendered, 'card')} changed since ${unrendered === 1 ? 'its image was' : 'their images were'} rendered`,
    symbol && `${version || unrendered ? symbol : plural(symbol, 'card')} ${symbol === 1 ? 'shows' : 'show'} an old symbol`].filter(Boolean).join(' · ');
}
/** The re-render dialog: `body` above the list of what changed in how cards are drawn (changes: none, no list). */
function openRerenderDialog(st, title, body, changes = st.changes) {
  $('#rerenderTitle').textContent = title;
  $('#rerenderBody').textContent = body;
  $('#rerenderChanges').innerHTML = changes.length ? changesHtml(changes) : '';
  $('#rerenderChanges').hidden = !changes.length;
  $('#rerenderAuto').checked = autoRerender;
  $('#rerenderGo').textContent = `Re-render ${plural(st.outdated, 'card')}`;
  $('#rerenderDlg').showModal();
}
function showRerenderDialog(st, { afterUpdate = true } = {}) {
  openRerenderDialog(st, afterUpdate ? `Card Studio was updated to v${st.version}` : 'Re-render old cards',
    `${outdatedText(st)}. Re-render ${st.outdated === 1 ? 'it' : 'them'} so ${st.outdated === 1 ? 'it looks' : 'they look'} the way v${st.version} draws cards?`);
}
/**
 * After an Assigned symbol, the Default symbol or the Themes changed: saved images that now show an old symbol are
 * re-rendered in the background, without asking (cards only made with an older version wait for the user).
 */
async function checkOldSymbols() {
  try { const st = await rerenderPost({ action: 'start', reason: 'symbol' }); if (st.job?.running) watchRerender(st); }
  catch (e) { toast(`Re-render failed: ${e.message}`, 'error'); }
}
function setAutoRerender(on) { autoRerender = on; $('#optAutoRerender').checked = on; saveSetting('autoRerender', on); }
async function startRerender() {
  const st = await (await api('/api/rerender', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) })).json();
  if (st.job?.running) { rerenderAnnounce.add(st.job.id); watchRerender(st); }
}
function showRerenderPill(job) {
  $('#rerenderPillText').textContent = `· ${job.done} of ${job.total}${job.urgent ? ` · ${job.urgent} needed now first` : ''}`;
  $('#rerenderPillBar').style.width = `${Math.round((job.done / Math.max(1, job.total)) * 100)}%`;
  rerenderLastJob = job;
  const hidden = rerenderHiddenRun === job.id || dockCollapsed('rerender'); // hidden (or a window is open): a small row with Show instead
  $('#rerenderMiniText').textContent = `Re-rendering cards · ${job.done} of ${job.total}`;
  const quiet = rerenderQuiet && job.id === rerenderQuiet.id && job.total <= rerenderQuiet.total; // only a print's cards: the print shows it
  $('#rerenderPill').hidden = hidden || quiet; $('#rerenderMini').hidden = !hidden || quiet;
  syncDock();
}
async function showRerenderAgain() {
  rerenderHiddenRun = null; if (modalStack.length) dockOpened.add('rerender');
  try { const st = await rerenderStatus(); if (st.job?.running) showRerenderPill(st.job); } catch {}
}
async function watchRerender(st) {
  clearTimeout(rerenderTimer);
  try { st ??= await rerenderStatus(); } catch { rerenderTimer = setTimeout(() => watchRerender(), 5000); return; }
  await syncWaiting(st);
  const job = st.job;
  if (job?.running) { showRerenderPill(job); rerenderTimer = setTimeout(() => watchRerender(), 2000); return; }
  rerenderLastJob = null; $('#rerenderPill').hidden = $('#rerenderMini').hidden = true; syncDock();
  if (!job || rerenderShown === job.id) return; // this run's end was told already
  rerenderShown = job.id;
  if (rerenderWaits && !job.failed && !job.stopped) return; // whoever waited tells the user
  // a run the user didn't start on purpose (batch saves, symbol changes) ends quietly: the library's tags tell
  if (!rerenderAnnounce.has(job.id) && !job.failed && !job.stopped) return;
  const ok = job.done - job.failed;
  toast(job.stopped ? `Re-rendering stopped: ${plural(ok, 'card')} done, the rest can be re-rendered from the settings menu`
    : job.failed ? `Re-rendered ${plural(ok, 'card')}; ${job.failed} failed (see Download logs)` : `Re-rendered ${plural(ok, 'card')} with v${st.version}`, job.failed ? 'error' : '');
}
$('#rerenderGo').addEventListener('click', () => {
  if ($('#rerenderAuto').checked !== autoRerender) setAutoRerender($('#rerenderAuto').checked);
  $('#rerenderDlg').close();
  startRerender().catch((e) => toast(`Re-render failed: ${e.message}`, 'error'));
});
$('#rerenderLater').addEventListener('click', () => {
  if ($('#rerenderAuto').checked !== autoRerender) setAutoRerender($('#rerenderAuto').checked);
  $('#rerenderDlg').close();
  tips.hint('rerender-later', '#btnMore', 'Re-render later', 'The settings menu has <b>Re-render old cards</b> whenever you want to do it.');
});
$('#btnRerenderHide').addEventListener('click', async () => {
  try { const st = await rerenderStatus(); if (st.job?.running) { rerenderHiddenRun = st.job.id; showRerenderPill(st.job); } } catch {}
});
$('#rerenderMini').addEventListener('click', showRerenderAgain);
$('#btnRerenderStop').addEventListener('click', async () => {
  await api('/api/rerender', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'stop' }) }).catch(() => {});
  $('#rerenderPillText').textContent = '· stopping after this card';
});
$('#optAutoRerender').addEventListener('change', (e) => setAutoRerender(e.target.checked));
$('#menuRerender').addEventListener('click', async () => {
  $('#moreMenu').hidePopover();
  try {
    const st = await rerenderStatus();
    if (st.job?.running) return showRerenderAgain(); // running: show its progress again
    if (!st.outdated) return toast(`Every saved card is rendered with v${st.version}`);
    showRerenderDialog(st, { afterUpdate: false });
  } catch (e) { toast(e.message, 'error'); }
});
$('#moreMenu').addEventListener('toggle', async (e) => { // how many cards are old, under the menu item
  if (e.newState !== 'open') return;
  try {
    const st = await rerenderStatus();
    $('#menuRerenderNote').textContent = st.job?.running ? `Re-rendering now: ${st.job.done} of ${st.job.total}`
      : st.outdated ? outdatedText(st) : `Every saved card is up to date with v${st.version}`;
  } catch {}
});

// ---------- what's new: the changelog ----------
// CHANGELOG.md as the server has it (the repo's, or the copy next to the packaged app), in a small Markdown subset:
// ## version headings, ### sections, - bullets (wrapped lines indented), paragraphs, **bold** and `code`.
const changelogDlg = $('#changelogDlg');
const mdInline = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
function changelogHtml(text, version) {
  const out = [], sections = [];
  let list = null, para = null;
  const flush = () => {
    if (para) { out.push(`<p>${mdInline(para.join(' '))}</p>`); para = null; }
    if (list) { out.push(`<ul>${list.map((li) => `<li>${mdInline(li)}</li>`).join('')}</ul>`); list = null; }
  };
  for (const line of text.split(/\r?\n/)) {
    let m;
    if (/^# /.test(line)) { flush(); continue; } // the file's own title
    if ((m = line.match(/^## (.+)/))) {
      flush();
      const head = m[1].trim(), ver = head.match(/^v?(\d+(?:\.\d+)+)/)?.[1] || null, id = `cl-${sections.length}`;
      const label = /^unreleased/i.test(head) ? 'Unreleased (in development)' : head;
      sections.push({ id, label, ver });
      out.push(`${sections.length > 1 ? '</section>' : ''}<section class="cl-ver${ver === version ? ' current' : ''}" id="${id}"><h3>${esc(label)}${ver === version ? ' <span class="cl-yours">Your version</span>' : ''}</h3>`);
      continue;
    }
    if ((m = line.match(/^### (.+)/))) { flush(); out.push(`<h4>${mdInline(m[1])}</h4>`); continue; }
    if ((m = line.match(/^[-*] (.*)/))) { if (para) flush(); (list ??= []).push(m[1]); continue; }
    if (list && /^\s{2,}\S/.test(line)) { list[list.length - 1] += ` ${line.trim()}`; continue; } // a wrapped bullet
    if (!line.trim()) { flush(); continue; }
    if (list) flush();
    (para ??= []).push(line.trim());
  }
  flush();
  if (sections.length) out.push('</section>');
  return { html: out.join(''), sections };
}
async function openChangelog() {
  $('#moreMenu').hidePopover();
  changelogDlg.showModal();
  $('#changelogBody').innerHTML = '<div class="lib-empty">Loading…</div>';
  try {
    const { text, version } = await (await api('/api/changelog')).json();
    const { html, sections } = changelogHtml(text, version);
    $('#changelogBody').innerHTML = html || '<div class="lib-empty">The changelog is empty.</div>';
    $('#changelogJump').innerHTML = sections.map((s) => `<option value="${s.id}">${esc(s.ver ? `v${s.ver}${s.ver === version ? ' (yours)' : ''}` : s.label)}</option>`).join('');
    $('#changelogBody').scrollTop = 0;
  } catch (e) { $('#changelogBody').innerHTML = `<div class="lib-empty">${esc(e.message)}</div>`; $('#changelogJump').innerHTML = ''; }
}
$('#menuChangelog').addEventListener('click', openChangelog);
$('#btnChangelogClose').addEventListener('click', () => changelogDlg.close());
$('#changelogJump').addEventListener('change', (e) => { const sec = document.getElementById(e.target.value); if (sec) $('#changelogBody').scrollTop = sec.offsetTop - $('#changelogBody').offsetTop; });
$('#changelogBody').addEventListener('scroll', () => { // the menu follows the version in view
  const body = $('#changelogBody'), top = body.scrollTop + body.offsetTop + 8;
  const secs = [...body.querySelectorAll('section.cl-ver')];
  const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 4; // short last sections never reach the top
  const cur = atEnd ? secs.at(-1) : secs.filter((s) => s.offsetTop <= top).at(-1) || secs[0];
  if (cur && $('#changelogJump').value !== cur.id) $('#changelogJump').value = cur.id;
}, { passive: true });

// ---------- database: SQL queries on studio.db ----------
// For looking into the saved cards and art library. Read-only unless "Allow changes" is on (never remembered), and then
// every statement that isn't a plain query is confirmed first. Up to 1000 rows come back.
const dbDlg = $('#dbDlg');
let dbLast = null; // the last result, for Copy results and the value strip
const DB_EXAMPLES = () => [
  ['Cards, last edited first', "SELECT id, name, json_extract(data, '$.type') AS type, json_extract(data, '$.template') AS frame, render_version, updated\nFROM cards\nORDER BY updated DESC"],
  ['Cards rendered with an older version', `SELECT id, name, render_version, updated\nFROM cards\nWHERE render_version IS NULL OR render_version <> '${config.version || ''}'`],
  ['Cards per set', "SELECT json_extract(data, '$.footer.set') AS set_code, COUNT(*) AS cards\nFROM cards\nGROUP BY set_code\nORDER BY cards DESC"],
  ['Cards per rarity', "SELECT COALESCE(json_extract(data, '$.footer.rarity'), 'C') AS rarity, COUNT(*) AS cards\nFROM cards\nGROUP BY rarity\nORDER BY cards DESC"],
  ['Cards without art', "SELECT id, name, json_extract(data, '$.type') AS type\nFROM cards\nWHERE art_id IS NULL\nORDER BY name"],
  ['Cards whose text mentions…', "SELECT id, name, json_extract(data, '$.oracle') AS rules\nFROM cards\nWHERE json_extract(data, '$.oracle') LIKE '%flying%'\nORDER BY name"],
  ['Art not used by any card', 'SELECT a.id, a.name, a.width, a.height, a.added\nFROM art a\nWHERE NOT EXISTS (SELECT 1 FROM cards c WHERE c.art_id = a.id)\nORDER BY a.added DESC'],
  ['Art and how many cards use it', 'SELECT a.name, a.width, a.height, COUNT(c.id) AS cards\nFROM art a LEFT JOIN cards c ON c.art_id = a.id\nGROUP BY a.id\nORDER BY cards DESC, a.name'],
  ['Tables and columns', "SELECT m.name AS table_name, p.name AS column_name, p.type\nFROM sqlite_master m JOIN pragma_table_info(m.name) p\nWHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%'\nORDER BY m.name, p.cid"],
];
const READ_ONLY_SQL = /^\s*(SELECT|WITH|EXPLAIN|VALUES|PRAGMA\s+(table_info|table_list|index_list|index_info|foreign_key_list|database_list)\b)/i;
const dbText = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
function openDb() {
  $('#moreMenu').hidePopover();
  $('#dbExamples').innerHTML = '<option value="">Examples</option>' + DB_EXAMPLES().map(([label], i) => `<option value="${i}">${esc(label)}</option>`).join('');
  $('#dbWrite').checked = false; // changes are allowed for one visit at most
  if (!$('#dbSql').value) $('#dbSql').value = dbLastQuery || DB_EXAMPLES()[0][1];
  dbDlg.showModal(); $('#dbSql').focus();
  tips.hint('database', '#dbSql', 'Database', 'Write a SQL query and press <b>Ctrl+Enter</b>. <b>Examples</b> has some to start from; nothing can change unless you turn on <b>Allow changes</b>.');
}
async function runDb() {
  const sql = $('#dbSql').value.trim(), allowWrite = $('#dbWrite').checked;
  if (!sql) return;
  if (allowWrite && !READ_ONLY_SQL.test(sql)) {
    const ok = await confirmModal({ title: 'Change the database?', ok: 'Run',
      body: '<p>This statement runs directly on the saved cards and art library, and can\'t be undone. Card images are not re-rendered: use <b>Re-render old cards</b> afterwards if card data changed.</p><p>For a backup first: settings menu → <b>Export everything</b>.</p>' });
    if (!ok) return;
  }
  dbLastQuery = sql; saveSetting('dbLastQuery', sql);
  $('#btnDbRun').disabled = true; $('#dbStatus').textContent = 'Running…';
  try {
    const r = await (await api('/api/db/query', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql, allowWrite }) })).json();
    dbLast = r;
    if (r.columns) {
      $('#dbStatus').textContent = `${plural(r.rowCount, 'row')}${r.truncated ? `, first ${r.rows.length} shown` : ''} · ${r.ms} ms`;
      $('#dbResult').innerHTML = r.rows.length ? `<table class="db-table"><thead><tr>${r.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.rows.map((row, i) => `<tr>${row.map((v, j) => `<td data-r="${i}" data-c="${j}" class="${v === null ? 'null' : typeof v === 'number' ? 'num' : ''}"><span>${v === null ? 'NULL' : esc(dbText(v).slice(0, 300))}</span></td>`).join('')}</tr>`).join('')}</tbody></table>`
        : '<div class="lib-empty">No rows.</div>';
    } else {
      $('#dbStatus').textContent = `${plural(r.changes, 'row')} changed · ${r.ms} ms`;
      $('#dbResult').innerHTML = `<div class="lib-empty">${plural(r.changes, 'row')} changed. Reopen the Card library or Art library to see it there.</div>`;
    }
    $('#btnDbCopy').disabled = !r.rows?.length;
    $('#dbCell').textContent = 'Click a value to see all of it here.';
  } catch (e) {
    dbLast = null; $('#btnDbCopy').disabled = true;
    $('#dbStatus').textContent = 'Error';
    $('#dbResult').innerHTML = `<div class="db-error">${esc(e.message)}</div>`;
  } finally { $('#btnDbRun').disabled = false; }
}
$('#menuDb').addEventListener('click', openDb);
$('#btnDbClose').addEventListener('click', () => dbDlg.close());
$('#btnDbRun').addEventListener('click', runDb);
$('#dbSql').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runDb(); } });
$('#dbExamples').addEventListener('change', (e) => {
  const ex = DB_EXAMPLES()[e.target.value];
  if (ex) { $('#dbSql').value = ex[1]; $('#dbSql').focus(); }
  e.target.value = '';
});
$('#dbResult').addEventListener('click', (e) => {
  const td = e.target.closest('td[data-r]'); if (!td || !dbLast?.rows) return;
  const v = dbLast.rows[td.dataset.r][td.dataset.c], text = dbText(v);
  let shown = v === null ? 'NULL' : text;
  if (typeof v === 'string' && /^[[{]/.test(v)) { try { shown = JSON.stringify(JSON.parse(v), null, 2); } catch {} } // JSON (card data): readable
  $('#dbCell').textContent = `${dbLast.columns[td.dataset.c]}:\n${shown}`;
  $('#dbResult').querySelector('td.picked')?.classList.remove('picked'); td.classList.add('picked');
});
$('#btnDbCopy').addEventListener('click', async () => {
  if (!dbLast?.rows) return;
  const clean = (v) => dbText(v).replace(/[\t\n\r]+/g, ' ');
  await navigator.clipboard.writeText([dbLast.columns, ...dbLast.rows].map((r) => r.map(clean).join('\t')).join('\n'));
  toast(`Copied ${plural(dbLast.rows.length, 'row')}`);
});

// ---------- print cards: A4 sheets as a PDF ----------
// Pick saved cards (top bar Print, or Print on the Card library's selection), set the gap, copies and crop marks, and
// the server makes a PDF with the cards at real size. That takes a while, so its progress shows at the bottom right (the dock).
const printDlg = $('#printDlg'), printSel = new Set(), printAnchor = { id: null };
let printGap = 0, printMarks = true, printJob = null;
let printIds = []; // the selected cards in print order: new picks go last, the list on the right reorders them by dragging
let printRerender = true; // re-render old cards before making the PDF (remembered)
// Same geometry as src/util/pdf.js, in mm: A4 page, a Magic card (2.5 x 3.5 in), the smallest margin.
const PAGE = { w: 210, h: 297 }, CARD_MM = { w: 63.5, h: 88.9 }, PAGE_MARGIN = 5;
function sheetLayout(gap) {
  const fit = (page, card) => Math.max(1, Math.floor((page - 2 * PAGE_MARGIN + gap) / (card + gap)));
  const cols = fit(PAGE.w, CARD_MM.w), rows = fit(PAGE.h, CARD_MM.h);
  return { cols, rows, perPage: cols * rows, x0: (PAGE.w - cols * CARD_MM.w - (cols - 1) * gap) / 2, y0: (PAGE.h - rows * CARD_MM.h - (rows - 1) * gap) / 2 };
}
const printGapValue = () => Math.min(10, Math.max(0, Math.round((Number($('#printGap').value) || 0) * 2) / 2));
const printCopies = () => Math.min(20, Math.max(1, Math.round(Number($('#printCopies').value) || 1)));
function printOrder() { // the selected cards in print order (printIds follows printSel: new ones last, in library order)
    const sorted = shownCards('', '*'), byId = new Map(sorted.map((c) => [c.id, c]));
    printIds = printIds.filter((id) => printSel.has(id) && byId.has(id));
    const have = new Set(printIds);
    for (const c of sorted) if (printSel.has(c.id) && !have.has(c.id)) printIds.push(c.id);
    return printIds.map((id) => byId.get(id));
  }
/** The cards the print window lists: the search text and the chosen set ('*' all, '' cards without a set). */
function printShown() {
  const set = $('#printSet').value;
  return shownCards($('#printSearch').value, set);
}
const fillPrintSets = () => fillSets($('#printSet'));
function renderPrintGrid() {
  const cards = printShown();
  $('#printGrid').innerHTML = cards.length ? cards.map((c) => `
    <div class="lib-item" role="button" tabindex="0" data-id="${c.id}" aria-label="${esc(c.name || 'Untitled')}">
      <img src="${thumbSrc(c)}" alt="" loading="lazy">
      <span class="check" aria-hidden="true">✓</span>
      <span class="name">${esc(c.name || 'Untitled')}</span>
    </div>`).join('') : `<div class="lib-empty">${libCards.length ? 'No cards match the filter.' : 'No saved cards yet: save a card to print it.'}</div>`;
  updatePrint();
}
/** One page of the preview: its cards (thumbnails) and crop marks, positioned in % of the page. */
function pageHtml(first, L, gap, pct) {
  let html = '';
  for (let i = 0; i < L.perPage; i++) {
    const c = first[i], x = L.x0 + (i % L.cols) * (CARD_MM.w + gap), y = L.y0 + Math.floor(i / L.cols) * (CARD_MM.h + gap);
    html += `<span class="pp-card" style="left:${pct(x, PAGE.w)};top:${pct(y, PAGE.h)};width:${pct(CARD_MM.w, PAGE.w)};height:${pct(CARD_MM.h, PAGE.h)};${c ? `background-image:url('${thumbSrc(c)}')` : 'opacity:.35'}"></span>`;
  }
  if (printMarks && first.length) { // crop marks in the margin, in line with the card edges
    const cols = Math.min(first.length, L.cols), rows = Math.ceil(first.length / L.cols), mark = 4;
    const xs = new Set(), ys = new Set();
    for (let c = 0; c < cols; c++) { const x = L.x0 + c * (CARD_MM.w + gap); xs.add(x.toFixed(2)); xs.add((x + CARD_MM.w).toFixed(2)); }
    for (let r = 0; r < rows; r++) { const y = L.y0 + r * (CARD_MM.h + gap); ys.add(y.toFixed(2)); ys.add((y + CARD_MM.h).toFixed(2)); }
    const top = L.y0, bottom = L.y0 + rows * CARD_MM.h + (rows - 1) * gap, left = L.x0, right = L.x0 + cols * CARD_MM.w + (cols - 1) * gap;
    for (const x of xs) for (const y of [top - 1 - mark, bottom + 1]) html += `<span class="pp-mark" style="left:${pct(x, PAGE.w)};top:${pct(y, PAGE.h)};width:1px;height:${pct(mark, PAGE.h)}"></span>`;
    for (const y of ys) for (const x of [left - 1 - mark, right + 1]) html += `<span class="pp-mark" style="left:${pct(x, PAGE.w)};top:${pct(y, PAGE.h)};height:1px;width:${pct(mark, PAGE.w)}"></span>`;
  }
  return html;
}
function updatePrint() {
  const gap = printGapValue(), L = sheetLayout(gap), copies = printCopies(), cards = printOrder();
  const n = cards.length * copies, pages = Math.ceil(n / L.perPage);
  for (const el of $('#printGrid').querySelectorAll('.lib-item')) {
    const on = printSel.has(el.dataset.id);
    el.classList.toggle('selected', on); el.setAttribute('aria-pressed', String(on));
  }
  const shown = printShown(), all = shown.length > 0 && shown.every((c) => printSel.has(c.id));
  const [selAll, selNone] = $('#btnPrintAll').children;
  selAll.classList.toggle('off', all); selNone.classList.toggle('off', !all);
  // every page, scrolling; positions in % of the page
  const placed = cards.flatMap((c) => Array(copies).fill(c)), pct = (v, of) => `${(v / of) * 100}%`;
  const pagesBox = $('#printPages'), pagesScroll = pagesBox.scrollTop;
  let pagesHtml = '';
  for (let p = 0; p < Math.max(1, pages); p++) pagesHtml += `<figure class="print-sheet"><div class="print-page">${pageHtml(placed.slice(p * L.perPage, (p + 1) * L.perPage), L, gap, pct)}</div><figcaption>Page ${p + 1} of ${Math.max(1, pages)}</figcaption></figure>`;
  pagesBox.innerHTML = pagesHtml; pagesBox.scrollTop = pagesScroll;

  const list = $('#printList'), scroll = list.scrollTop;
  list.innerHTML = cards.length ? cards.map((c) => `<li draggable="true" tabindex="0" data-id="${c.id}" title="Drag to move; Alt+↑/↓ with the keyboard"><span class="pl-grip" aria-hidden="true">⋮⋮</span><span class="pl-name" title="${esc(c.name || 'Untitled')}">${esc(c.name || 'Untitled')}</span>`
    + `${copies > 1 ? `<span class="pl-copies">× ${copies}</span>` : ''}<button type="button" class="pl-del" data-id="${c.id}" aria-label="Remove ${esc(c.name || 'Untitled')}" title="Remove from the print">✕</button></li>`).join('')
    : '<li class="pl-empty">Click cards on the left to add them.</li>';
  list.scrollTop = scroll;
  $('#printGapNote').textContent = gap ? `${L.perPage} cards per page, ${gap} mm apart: cut each card on its own.`
    : `${L.perPage} cards per page, edge to edge: one cut between neighbouring cards.`;
  const stale = staleCards(cards);
  $('#printStale').hidden = !stale.length;
  $('#printStaleText').textContent = `${stale.length === cards.length && stale.length > 1 ? `All ${stale.length}` : stale.length === 1 && cards.length === 1 ? 'This card' : `${stale.length} of these`} ${stale.length === 1 && cards.length === 1 ? 'was' : stale.length === 1 ? 'card was' : 'cards were'} rendered with an older version.`;
  $('#printRerender').checked = printRerender;
  $('#printSummary').textContent = n ? `${plural(n, 'card')} on ${plural(pages, 'page')}` : 'No cards selected';
  $('#btnPrintGo').disabled = !n || !!printJob;
  $('#btnPrintGo').title = printJob ? 'Print sheets are being made (see the progress at the bottom right)' : '';
}
async function openPrint(preselect = []) {
  printSel.clear(); for (const id of preselect) printSel.add(id);
  printAnchor.id = null; printIds = []; $('#printSearch').value = ''; $('#printSet').value = '*';
  $('#printGap').value = printGap; $('#printMarks').checked = printMarks; $('#printCopies').value = 1;
  printDlg.showModal();
  if (!libCards.length) $('#printGrid').innerHTML = '<div class="lib-empty">Loading…</div>';
  try { libCards = await (await api('/api/cards')).json(); }
  catch (e) { $('#printGrid').innerHTML = `<div class="lib-empty">${esc(e.message)}</div>`; return; }
  for (const id of [...printSel]) if (!libCards.some((c) => c.id === id)) printSel.delete(id);
  fillPrintSets();
  renderPrintGrid();
  tips.hint('print', '#btnPrintGo', 'Print cards', 'Pick cards on the left. The PDF has them at real size: print it at <b>100% / Actual size</b>.');
}
const fmtLeft = (s) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);
function showPrintBanner({ done, total, phase = null }) {
  printJob.last = { done, total, phase };
  const left = total - done, t = (performance.now() - printJob.t0) / 1000, pct = Math.round((done / Math.max(1, total)) * 100);
  const eta = phase ? phase : done >= total ? 'finishing the PDF' : done ? `about ${fmtLeft((t / done) * left)} left` : 'estimating time';
  $('#printBannerText').textContent = phase ? `· ${phase}: ${done} of ${plural(total, 'card')} done` : `· ${done} of ${plural(total, 'card')} done · ${left} to go · ${eta}`;
  $('#printBannerBar').style.width = `${pct}%`;
  $('#printMiniText').textContent = phase ? `Print sheets · re-rendering ${done} of ${total} first` : `Print sheets · ${pct}%`;
  const collapsed = !!printJob.hidden || dockCollapsed('print'); // hidden (or a window is open): the small row instead
  $('#printBanner').hidden = collapsed; $('#printMini').hidden = !collapsed;
  syncDock();
}
$('#btnPrintBannerHide').addEventListener('click', () => { if (printJob?.last) { printJob.hidden = true; showPrintBanner(printJob.last); } });
$('#printMini').addEventListener('click', () => { if (printJob?.last) { printJob.hidden = false; if (modalStack.length) dockOpened.add('print'); showPrintBanner(printJob.last); } });
async function startPrint() {
  const cards = printOrder();
  if (!cards.length || printJob) return;
  const gap = printGapValue(), copies = printCopies(), pages = Math.ceil(cards.length * copies / sheetLayout(gap).perPage);
  printJob = { t0: performance.now() }; updatePrint();
  try {
    const stale = printRerender ? staleCards(cards) : [];
    if (stale.length) { // old renders first, at the front of the re-render queue; the banner says so
      showPrintBanner({ phase: `re-rendering old cards first`, done: 0, total: stale.length });
      libCards = await rerenderAndWait(stale.map((c) => c.id), (done, total) => showPrintBanner({ phase: 're-rendering old cards first', done, total }), { quiet: true });
      printJob.t0 = performance.now(); // the estimate is for the PDF part
    }
    const { id, total } = await (await api('/api/cards/print', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: cards.map((c) => c.id), gap, cropMarks: printMarks, copies }) })).json();
    showPrintBanner({ done: 0, total });
    for (;;) {
      await new Promise((r) => setTimeout(r, 400));
      const p = await (await api(`/api/print-jobs/${id}`)).json();
      if (p.error) throw new Error(p.error);
      showPrintBanner(p);
      if (p.ready) break;
    }
    saveAs(`/api/print-jobs/${id}/pdf`); // named by the server
    toast(`Print sheets ready: ${plural(pages, 'page')}. Print at 100% / Actual size.`);
  } catch (err) { toast(`Print sheets failed: ${err.message}`, 'error'); }
  finally {
    printJob = null;
    $('#printBanner').hidden = $('#printMini').hidden = true; syncDock();
    if (printDlg.open) renderPrintGrid(); else updatePrint();
  }
}
$('#btnPrint').addEventListener('click', () => openPrint());
$('#btnPrintClose').addEventListener('click', () => printDlg.close());
$('#printSearch').addEventListener('input', renderPrintGrid);
$('#printSet').addEventListener('change', renderPrintGrid);
$('#printGrid').addEventListener('click', (e) => { if (!e.target.closest('.lib-item')) return; clickSelect(e, $('#printGrid'), printSel, printAnchor); updatePrint(); });
$('#printGrid').addEventListener('keydown', (e) => { const item = e.target.closest('.lib-item'); if (item && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); item.click(); } });
$('#btnPrintAll').addEventListener('click', () => {
  const shown = printShown(), on = !shown.every((c) => printSel.has(c.id));
  for (const c of shown) printSel[on ? 'add' : 'delete'](c.id);
  updatePrint();
});
$('#printGap').addEventListener('input', updatePrint);
$('#printGap').addEventListener('change', () => { $('#printGap').value = printGap = printGapValue(); saveSetting('printGap', printGap); updatePrint(); });
$('#printCopies').addEventListener('input', updatePrint);
$('#printCopies').addEventListener('change', () => { $('#printCopies').value = printCopies(); updatePrint(); });
$('#printMarks').addEventListener('change', (e) => { printMarks = e.target.checked; saveSetting('printMarks', printMarks); updatePrint(); });
$('#btnPrintGo').addEventListener('click', startPrint);
$('#printRerender').addEventListener('change', (e) => { printRerender = e.target.checked; saveSetting('printRerender', printRerender); });
$('#printList').addEventListener('click', (e) => { const del = e.target.closest('.pl-del'); if (del) { printSel.delete(del.dataset.id); updatePrint(); } });
// reorder the list: drag a row (a line shows where it lands), or Alt+↑/↓ on a focused row
let printDragId = null;
const printDropAt = (e) => { // index in printIds the dragged row would take
  const rows = [...$('#printList').querySelectorAll('li[data-id]')];
  const i = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
  return i < 0 ? rows.length : i;
};
const clearDropLine = () => $('#printList').querySelectorAll('.drop-before, .drop-after').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
function movePrintCard(id, to) {
  const from = printIds.indexOf(id);
  if (from < 0) return;
  printIds.splice(from, 1); printIds.splice(to > from ? to - 1 : to, 0, id);
  updatePrint();
  $(`#printList li[data-id="${id}"]`)?.focus();
}
$('#printList').addEventListener('dragstart', (e) => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  printDragId = li.dataset.id; li.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', li.dataset.id);
});
$('#printList').addEventListener('dragover', (e) => {
  if (!printDragId) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  const rows = [...$('#printList').querySelectorAll('li[data-id]')], at = printDropAt(e);
  clearDropLine();
  if (at < rows.length) rows[at].classList.add('drop-before'); else rows.at(-1)?.classList.add('drop-after');
});
$('#printList').addEventListener('drop', (e) => { if (!printDragId) return; e.preventDefault(); const id = printDragId, at = printDropAt(e); clearDropLine(); printDragId = null; movePrintCard(id, at); });
$('#printList').addEventListener('dragend', () => { printDragId = null; clearDropLine(); $('#printList').querySelector('.dragging')?.classList.remove('dragging'); });
$('#printList').addEventListener('keydown', (e) => {
  const li = e.target.closest('li[data-id]');
  if (!li || !e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  const i = printIds.indexOf(li.dataset.id);
  movePrintCard(li.dataset.id, e.key === 'ArrowUp' ? Math.max(0, i - 1) : Math.min(printIds.length, i + 2));
});

// ---------- draft persistence + keyboard ----------
const saveDraft = () => localStorage.setItem('card-studio-draft', JSON.stringify(state));
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); $('#btnSave').click(); }
});
window.addEventListener('beforeunload', saveDraft);

// ---------- start ----------
(async () => {
  try { config = await (await api('/api/config')).json(); checkVersion(config.version); } catch (e) { status(esc(`Server not reachable: ${e.message}`), 'error'); }
  await Promise.all([loadSymbols(), loadUsedSubtypes()]);
  try { applySettings(await (await api('/api/settings')).json()); } catch {} // defaults
  rerenderOnStart().catch((e) => reportError('warn', `re-render check failed: ${e.message}`));
  try { const d = JSON.parse(localStorage.getItem('card-studio-draft') || 'null'); if (d?.card) state = { warnings: [], renderNotes: [], ...d, card: { ...BLANK(), ...d.card } }; else state = starterState(); } catch {} // no draft: a new card, now that the settings say random or blank
  view = state.card.sourceId ? 'split' : 'new';
  fillForm(); showNotes(); render();
  // first launch: the welcome comes first (scheduled before the library's own tips)
  tips.hint('welcome', '#library h2', 'Welcome to Card Studio', 'Make your own Magic cards. Take a one-minute tour of the editor?',
    { delay: 300, actions: [{ label: 'Take the tour', primary: true, run: startTour }, { label: 'Not now' }] });
  openLibrary(); // the app opens on the card library; its first tile starts a new card
})();
