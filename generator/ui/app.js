// Card Studio front end: edit a card, live re-render through the local server, open/extract card images,
// pair hi-res art, save to the library, download the PNG.
const $ = (s) => document.querySelector(s);
const form = $('#editor');

const BLANK = () => ({
  name: '', mana: '', type: '', oracle: '', flavor: '', pt: '', template: 'regular',
  artId: null, artInfo: null, artName: '', cropId: null, artMode: 'fit', artScale: 1, artOffsetX: 0, artOffsetY: 0, sourceId: null, sourceTemplate: null,
  footerOn: true, footer: { rarity: 'C', number: '', set: '', language: 'EN', artist: '', year: String(new Date().getFullYear()), note: '', copyright: '' },
  setSymbolId: null,
});
const STARTER = () => ({ ...BLANK(), name: 'New Card', mana: '{1}{W}', type: 'Creature — Human Soldier', oracle: 'Vigilance', pt: '2/2' });

let state = { id: null, card: STARTER(), warnings: [], dirty: false };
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
async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { msg = (await res.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  return res;
}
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
  setSeg('#templateSeg', c.template);
  updateArtUI(); updateFooterUI(); updateSourceUI(); updateTitle();
}
form.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.name) return;
  setPath(state.card, el.name, el.type === 'checkbox' ? el.checked : el.value);
  if (el.name === 'footerOn') updateFooterUI();
  if (el.name === 'name') updateTitle();
  changed();
});
function changed({ now = false, soon = false } = {}) {
  state.dirty = true; updateTitle(); saveDraft();
  if (soon) { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = null; render(); }, 60); return; } // continuous input: keep frames coming
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { renderTimer = null; render(); }, now ? 0 : 350);
}
function updateTitle() {
  $('#docTitle').textContent = `${state.card.name || 'Untitled'}${state.id ? '' : ' — not saved'}${state.dirty && state.id ? ' — edited' : ''}`;
  document.title = `${state.card.name || 'Untitled'} · Card Studio`;
}
function setSeg(sel, value) {
  for (const b of document.querySelectorAll(`${sel} button`)) b.setAttribute('aria-checked', String(b.dataset.value === value));
}
$('#templateSeg').addEventListener('click', (e) => {
  const v = e.target.closest('button')?.dataset.value;
  if (!v || v === state.card.template) return;
  state.card.template = v; setSeg('#templateSeg', v); updateArtUI(); changed({ now: true });
});

// ---------- symbol palette ----------
const SYMBOLS = [['w', '{W}'], ['u', '{U}'], ['b', '{B}'], ['r', '{R}'], ['g', '{G}'], ['c', '{C}'], ['x', '{X}'],
  ['1', '{1}'], ['2', '{2}'], ['3', '{3}'], ['t', '{T}'], ['untap', '{untap}'], ['s', '{S}'], ['wp', '{W/P}'], ['rg', '{R/G}']];
let lastTextField = form.elements.oracle;
for (const el of [form.elements.mana, form.elements.oracle, form.elements.flavor]) el.addEventListener('focus', () => (lastTextField = el));
$('#palette').innerHTML = SYMBOLS.map(([f, code]) => `<button type="button" data-code="${code}" title="Insert ${code}"><img src="/symbols/${f}.svg" alt="${code}"></button>`).join('');
$('#palette').addEventListener('mousedown', (e) => e.preventDefault()); // keep the caret in the text field
$('#palette').addEventListener('click', (e) => {
  const code = e.target.closest('button')?.dataset.code;
  if (!code) return;
  const el = lastTextField, s = el.selectionStart ?? el.value.length, en = el.selectionEnd ?? s;
  el.value = el.value.slice(0, s) + code + el.value.slice(en);
  el.selectionStart = el.selectionEnd = s + code.length;
  el.focus();
  el.dispatchEvent(new Event('input', { bubbles: true }));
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
  setAdjust({ artOffsetX: Math.round(drag.ox + (e.clientX - drag.x) * drag.k), artOffsetY: Math.round(drag.oy + (e.clientY - drag.y) * drag.k) }, { soon: true });
});
const endDrag = () => { if (drag) { drag = null; imgNew.classList.remove('dragging'); changed({ now: true }); } };
imgNew.addEventListener('pointerup', endDrag);
imgNew.addEventListener('pointercancel', endDrag);
imgNew.addEventListener('wheel', (e) => {
  if (!state.card.artId || !(e.ctrlKey || e.metaKey)) return; // plain wheel keeps scrolling the page
  e.preventDefault();
  setAdjust({ artScale: clampScale((Number(state.card.artScale) || 1) * Math.exp(-e.deltaY * 0.01)) }, { soon: true });
}, { passive: false });

// ---------- footer / set symbol ----------
function updateFooterUI() {
  $('#footerFields').classList.toggle('disabled', !state.card.footerOn);
  $('#symbolThumb').hidden = !state.card.setSymbolId;
  if (state.card.setSymbolId) $('#symbolThumb').src = `/api/file/${state.card.setSymbolId}`;
  $('#btnSymbolReset').hidden = !state.card.setSymbolId;
}
$('#btnSymbol').addEventListener('click', () => $('#fileSymbol').click());
$('#fileSymbol').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { state.card.setSymbolId = (await upload(f)).id; updateFooterUI(); changed({ now: true }); }
  catch (err) { toast(`Symbol upload failed: ${err.message}`, 'error'); }
});
$('#btnSymbolReset').addEventListener('click', () => { state.card.setSymbolId = null; updateFooterUI(); changed({ now: true }); });

// ---------- original card (opened from an image) ----------
function updateSourceUI() {
  const has = !!state.card.sourceId;
  $('#viewSeg').hidden = !has;
  if (!has) view = 'new';
  if (has) $('#imgOriginal').src = `/api/file/${state.card.sourceId}`;
  setSeg('#viewSeg', view);
  $('#figOriginal').hidden = !has || view === 'new';
  $('#figNew').hidden = has && view === 'original';
  $('#cards').classList.toggle('split', has && view === 'split');
  $('#capNew').textContent = has ? 'Re-rendered' : 'Preview';
}
$('#viewSeg').addEventListener('click', (e) => { const v = e.target.closest('button')?.dataset.value; if (v) { view = v; updateSourceUI(); } });

// ---------- render ----------
function showNotes() {
  const items = [...(state.artNote ? [{ text: state.artNote, kind: state.card.artId && state.card.artId !== state.card.cropId ? 'info' : '' }] : []),
    ...state.warnings.map((w) => ({ text: `Text recognition: ${w}`, kind: '' })), ...(state.renderNotes || []).map((t) => ({ text: t, kind: 'info' }))];
  $('#notes').innerHTML = items.map((n) => `<li class="${n.kind}">${esc(n.text)}</li>`).join('');
}
async function render() {
  // one request in flight; changes made meanwhile trigger exactly one follow-up render with the latest state
  if (rendering) { renderAgain = true; return; }
  rendering = true;
  $('#imgNew').classList.add('stale');
  status('<span class="spin"></span>Rendering…');
  try {
    const { cropInfo, artInfo, ...card } = state.card;
    const res = await api('/api/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ card }) });
    const blob = await res.blob();
    lastPng = blob;
    const old = $('#imgNew').src;
    $('#imgNew').src = URL.createObjectURL(blob);
    if (old.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(old), 1000);
    state.renderNotes = JSON.parse(decodeURIComponent(res.headers.get('X-Render-Notes') || '%5B%5D'));
    showNotes();
    status(`Rendered in ${res.headers.get('X-Render-Ms')} ms`);
  } catch (e) {
    status(esc(`Render failed: ${e.message}`), 'error');
  } finally {
    rendering = false;
    if (renderAgain) { renderAgain = false; render(); } else $('#imgNew').classList.remove('stale');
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
  if (state.dirty && !confirm('Open a new card image? Unsaved changes to the current card will be lost.')) return;
  try {
    status('<span class="spin"></span>Uploading card…');
    const up = await upload(file);
    status('<span class="spin"></span>Reading card text…');
    const r = await extract(up.id);
    const { card, artNote } = cardFromExtract(r);
    state = { id: null, dirty: false, warnings: r.warnings, renderNotes: [], artNote, card };
    view = 'split';
    fillForm(); showNotes(); saveDraft();
    toast(`Read “${state.card.name || 'card'}” in ${(r.ms / 1000).toFixed(1)} s${r.art ? ' and paired its art' : ''}${r.warnings.length ? ` — ${r.warnings.length} warning(s)` : ''}`);
    render();
  } catch (e) { status(''); toast(`Couldn't open the card: ${e.message}`, 'error'); }
}
$('#btnOpen').addEventListener('click', () => $('#fileCard').click());
const openFiles = (files) => { files = [...files]; if (files.length > 1) addBatchFiles(files); else if (files[0]) openCardImage(files[0]); };
$('#fileCard').addEventListener('change', (e) => { openFiles(e.target.files); e.target.value = ''; });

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
$('#btnNew').addEventListener('click', () => {
  if (state.dirty && !confirm('Start a new card? Unsaved changes will be lost.')) return;
  state = { id: null, card: STARTER(), warnings: [], renderNotes: [], dirty: false };
  view = 'new'; fillForm(); showNotes(); saveDraft(); render();
});
$('#btnSave').addEventListener('click', async () => {
  const btn = $('#btnSave'); btn.disabled = true;
  try {
    const { cropInfo, artInfo, ...card } = state.card;
    const r = await (await api('/api/cards', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: state.id, card: { ...card, artInfo, cropInfo } }) })).json();
    state.id = r.id; state.dirty = false; updateTitle(); saveDraft();
    toast('Saved to library');
  } catch (e) { toast(`Save failed: ${e.message}`, 'error'); }
  finally { btn.disabled = false; }
});
$('#btnDownload').addEventListener('click', () => {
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

// ---------- library ----------
const lib = $('#library');
let libCards = [], libSelecting = false;
const libSelected = new Set();
function updateLibSel() {
  $('#libGrid').classList.toggle('selecting', libSelecting);
  $('#libSel').hidden = !libSelecting;
  $('#btnLibSelect').hidden = libSelecting;
  const n = libSelected.size;
  $('#libSelCount').textContent = `${n} selected`;
  $('#btnLibSelZip').disabled = $('#btnLibSelDel').disabled = $('#btnLibSelEdit').disabled = !n;
  $('#btnLibSelAll').textContent = n && n === libCards.length ? 'Select none' : 'Select all';
  for (const el of $('#libGrid').querySelectorAll('.lib-item')) {
    el.classList.toggle('selected', libSelected.has(el.dataset.id));
    el.setAttribute('aria-pressed', libSelecting ? String(libSelected.has(el.dataset.id)) : 'false');
  }
}
async function openLibrary() {
  if (!lib.open) { libSelecting = false; libSelected.clear(); lib.showModal(); }
  $('#libGrid').innerHTML = '<div class="lib-empty">Loading…</div>';
  try {
    libCards = await (await api('/api/cards')).json();
    for (const id of [...libSelected]) if (!libCards.some((c) => c.id === id)) libSelected.delete(id);
    $('#libGrid').innerHTML = libCards.length ? libCards.map((c) => `
      <div class="lib-item" role="button" tabindex="0" data-id="${c.id}">
        <img src="${c.thumb}?v=${encodeURIComponent(c.updated)}" alt="" loading="lazy">
        <span class="check" aria-hidden="true">✓</span>
        <span class="name">${esc(c.name || 'Untitled')}</span>
        <span class="when">${new Date(c.updated).toLocaleString()}</span>
        <button class="del" data-del="${c.id}" aria-label="Delete ${esc(c.name || 'card')}" title="Delete">✕</button>
      </div>`).join('') : '<div class="lib-empty">No saved cards yet. Use <b>Save</b> to keep the card you are working on.</div>';
  } catch (e) { $('#libGrid').innerHTML = `<div class="lib-empty">${esc(e.message)}</div>`; }
  updateLibSel();
}
async function deleteCards(ids) {
  const names = ids.map((id) => libCards.find((c) => c.id === id)?.name || 'Untitled');
  const ok = await confirmModal({
    title: ids.length === 1 ? `Delete “${names[0]}”?` : `Delete ${ids.length} cards?`,
    body: `${ids.length === 1 ? 'The card and its rendered image are' : 'These cards and their rendered images are'} removed from the library. This can't be undone.${ids.length > 1 ? nameList(names) : ''}`,
  });
  if (!ok) return;
  await Promise.all(ids.map((id) => api(`/api/cards/${id}`, { method: 'DELETE' })));
  if (ids.includes(state.id)) { state.id = null; state.dirty = true; updateTitle(); }
  for (const id of ids) libSelected.delete(id);
  toast(`Deleted ${ids.length === 1 ? `“${names[0]}”` : `${ids.length} cards`}`);
  return openLibrary();
}
async function loadCard(id, { warnings = [], artNote = '' } = {}) {
  if (state.dirty && !confirm('Open this card? Unsaved changes to the current card will be lost.')) return;
  const { card } = await (await api(`/api/cards/${id}`)).json();
  state = { id, card: { ...BLANK(), ...card, footer: { ...BLANK().footer, ...card.footer } }, warnings, artNote, renderNotes: [], dirty: false };
  view = card.sourceId ? 'split' : 'new';
  lib.close(); batchDlg.close(); fillForm(); showNotes(); saveDraft(); render();
}
function saveAs(href, filename = '') {
  const a = document.createElement('a');
  a.href = href; a.download = filename; // empty: the server's file name (Content-Disposition)
  document.body.appendChild(a); a.click(); a.remove();
}
async function downloadZip(ids, filename, endpoint = '/api/cards/zip') {
  const blob = await (await api(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) })).blob();
  const href = URL.createObjectURL(blob);
  saveAs(href, filename);
  setTimeout(() => URL.revokeObjectURL(href), 5000);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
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
$('#btnLibSelDone').addEventListener('click', () => { libSelecting = false; libSelected.clear(); libAnchor.id = null; updateLibSel(); });
$('#btnLibSelAll').addEventListener('click', () => {
  if (libSelected.size === libCards.length) libSelected.clear(); else for (const c of libCards) libSelected.add(c.id);
  updateLibSel();
});
$('#btnLibSelDel').addEventListener('click', () => deleteCards([...libSelected]).catch((err) => toast(err.message, 'error')));
$('#btnLibSelZip').addEventListener('click', async (e) => {
  const btn = e.currentTarget, ids = libCards.filter((c) => libSelected.has(c.id)).map((c) => c.id);
  btn.disabled = true;
  try { await downloadZip(ids, `cards-${stamp()}.zip`); toast(`Downloading ${plural(ids.length, 'card')}`); }
  catch (err) { toast(`Download failed: ${err.message}`, 'error'); }
  finally { btn.disabled = !libSelected.size; }
});
$('#btnLibrary').addEventListener('click', openLibrary);
$('#btnLibClose').addEventListener('click', () => lib.close());
$('#btnLibZip').addEventListener('click', async (e) => {
  const btn = e.currentTarget; btn.disabled = true;
  try {
    const cards = await (await api('/api/cards')).json();
    if (!cards.length) return toast('No saved cards yet', 'error');
    await downloadZip(cards.map((c) => c.id), `cards-${stamp()}.zip`);
  } catch (err) { toast(`Download failed: ${err.message}`, 'error'); }
  finally { btn.disabled = false; }
});

// ---------- bulk edit (selected cards) ----------
const bulkDlg = $('#bulkDlg'), bulkForm = $('#bulkForm');
let bulkSymbolId = null, bulkTemplate = 'regular', bulkRunning = false;
const bulkOn = (f) => bulkForm.querySelector(`[data-f="${f}"]`).checked;
const tick = (f) => { bulkForm.querySelector(`[data-f="${f}"]`).checked = true; updateBulk(); };
function bulkOrder() { // selected cards in numbering order
  const sel = [...libSelected].map((id) => libCards.find((c) => c.id === id)).filter(Boolean);
  const order = bulkForm.numOrder.value;
  if (order === 'name') return sel.sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }));
  if (order === 'listed') return libCards.filter((c) => libSelected.has(c.id));
  return sel;
}
const bulkNumber = (k) => String((Number(bulkForm.numStart.value) || 0) + k).padStart(Math.min(6, Math.max(1, Number(bulkForm.numDigits.value) || 1)), '0');
function updateBulk() {
  const n = libSelected.size, any = [...bulkForm.querySelectorAll('[data-f]')].some((c) => c.checked);
  $('#bulkApply').disabled = bulkRunning || !any;
  $('#bulkTitle').textContent = `Edit ${plural(n, 'card')}`;
  const cards = bulkOrder();
  $('#bulkNumPreview').textContent = cards.length ? `${cards[0].name || "Untitled"} → ${bulkNumber(0)}${cards.length > 1 ? ` … ${bulkNumber(cards.length - 1)}` : ''}` : '';
  $('#bulkSymbolThumb').hidden = !bulkSymbolId;
  if (bulkSymbolId) $('#bulkSymbolThumb').src = `/api/file/${bulkSymbolId}`;
  $('#bulkSymbolNote').textContent = bulkSymbolId ? '' : 'default star (colored by rarity)';
  setSeg('#bulkTemplate', bulkTemplate);
}
function openBulk() {
  if (!libSelected.size) return;
  bulkForm.reset(); bulkSymbolId = null; bulkTemplate = 'regular';
  bulkForm.year.placeholder = String(new Date().getFullYear());
  $('#bulkProgress').hidden = true;
  updateBulk(); bulkDlg.showModal();
}
// typing in a field ticks it
bulkForm.addEventListener('input', (e) => {
  const t = e.target;
  if (t.matches('[data-f]')) return updateBulk();
  const f = { numStart: 'number', numDigits: 'number', numOrder: 'number' }[t.name] || t.name;
  if (bulkForm.querySelector(`[data-f="${f}"]`)) tick(f); else updateBulk();
});
$('#bulkTemplate').addEventListener('click', (e) => { const b = e.target.closest('button[data-value]'); if (b) { bulkTemplate = b.dataset.value; tick('template'); } });
$('#btnBulkSymbol').addEventListener('click', () => $('#fileBulkSymbol').click());
$('#fileBulkSymbol').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { bulkSymbolId = (await upload(f)).id; tick('symbol'); } catch (err) { toast(`Symbol upload failed: ${err.message}`, 'error'); }
});
$('#btnBulkSymbolDefault').addEventListener('click', () => { bulkSymbolId = null; tick('symbol'); });
$('#bulkCancel').addEventListener('click', () => { if (!bulkRunning) bulkDlg.close(); });
bulkDlg.addEventListener('cancel', (e) => { if (bulkRunning) e.preventDefault(); });
$('#bulkApply').addEventListener('click', async () => {
  const cards = bulkOrder();
  const base = {}, footer = {};
  if (bulkOn('template')) base.template = bulkTemplate;
  if (bulkOn('symbol')) base.setSymbolId = bulkSymbolId;
  for (const f of ['set', 'rarity', 'language', 'artist', 'year', 'note', 'copyright']) if (bulkOn(f)) footer[f] = bulkForm[f].value.trim();
  const numbered = bulkOn('number');
  bulkRunning = true; updateBulk();
  $('#bulkProgress').hidden = false;
  let done = 0, failed = 0, next = 0;
  const progress = () => { $('#bulkBar').style.width = `${((done + failed) / cards.length) * 100}%`; $('#bulkCount').textContent = `${done} of ${cards.length} updated${failed ? ` · ${failed} failed` : ''}`; };
  progress();
  const worker = async () => {
    while (next < cards.length) {
      const k = next++;
      const patch = { ...base, footer: { ...footer, ...(numbered ? { number: bulkNumber(k) } : {}) } };
      try { await api(`/api/cards/${cards[k].id}/patch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }); done++; }
      catch { failed++; }
      progress();
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(BATCH_JOBS, cards.length) }, worker)); }
  finally { bulkRunning = false; }
  // the card in the editor: pick up the change unless it has unsaved edits
  if (state.id && cards.some((c) => c.id === state.id)) {
    if (state.dirty) toast('The card in the editor has unsaved changes, so it still shows the old values', 'error');
    else {
      const { card } = await (await api(`/api/cards/${state.id}`)).json();
      state.card = { ...BLANK(), ...card, footer: { ...BLANK().footer, ...card.footer } };
      fillForm(); saveDraft(); render();
    }
  }
  toast(`Updated ${plural(done, 'card')}${failed ? ` · ${failed} failed` : ''}`, failed ? 'error' : undefined);
  bulkDlg.close();
  openLibrary();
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
  $('#btnArtSelZip').textContent = n > 1 ? 'Download (ZIP)' : 'Download';
  $('#btnArtSelAll').textContent = n && n === artItems.length ? 'Select none' : 'Select all';
  for (const el of $('#artGrid').querySelectorAll('.art-item')) {
    el.classList.toggle('selected', artSelected.has(el.dataset.id));
    el.setAttribute('aria-pressed', artSelecting ? String(artSelected.has(el.dataset.id)) : 'false');
  }
}
async function openArtLibrary() {
  if (!artLib.open) { artSelecting = false; artSelected.clear(); artLib.showModal(); }
  $('#artGrid').innerHTML = '<div class="lib-empty">Loading…</div>';
  try {
    let items = await (await api('/api/art')).json();
    const c = state.card;
    let ranked = null;
    if (c.sourceId && items.length) { // order by similarity to the opened card image
      ranked = await (await api('/api/art/match', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: c.sourceId, template: c.sourceTemplate || c.template, name: c.name }) })).json();
      const score = new Map(ranked.map((r) => [r.id, r.score]));
      items = items.map((i) => ({ ...i, score: score.get(i.id) ?? -1 })).sort((a, b) => b.score - a.score);
    }
    artItems = items;
    $('#artLibSub').textContent = c.sourceId ? `Sorted by similarity to “${c.name || 'the opened card'}”. Click art to use it on the card.`
      : 'Original art, kept here to pair with cards. Click art to use it on the current card.';
    $('#artGrid').innerHTML = items.length ? items.map((i, k) => `
      <div class="lib-item art-item${i.id === c.artId ? ' current' : ''}" role="button" tabindex="0" data-id="${i.id}">
        <img src="${i.thumb}" alt="" loading="lazy">
        <span class="check" aria-hidden="true">✓</span>
        ${ranked ? `<span class="score${k === 0 && i.score >= 0.5 ? ' best' : ''}">${k === 0 && i.score >= 0.5 ? 'Best match · ' : ''}${Math.max(0, Math.round(i.score * 100))}% similar</span>` : ''}
        <span class="name">${esc(i.name)}</span>
        <span class="when">${i.width}×${i.height}${i.id === c.artId ? ' · on this card' : ''}</span>
        <button class="del" data-del="${i.id}" aria-label="Remove ${esc(i.name)} from the art library" title="Remove from art library">✕</button>
      </div>`).join('')
      : '<div class="lib-empty">No art yet. Use <b>Add art…</b> or drop images here — the original, full-resolution art your cards were made from.</div>';
    for (const id of [...artSelected]) if (!items.some((i) => i.id === id)) artSelected.delete(id);
  } catch (e) { $('#artGrid').innerHTML = `<div class="lib-empty">${esc(e.message)}</div>`; }
  updateArtSel();
}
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
  if (art) { state.artNote = ''; useArt(art); showNotes(); artLib.close(); toast(`Using ${art.name}`); }
});
$('#artGrid').addEventListener('keydown', (e) => { const item = e.target.closest('.art-item'); if (item && (e.key === 'Enter' || (artSelecting && e.key === ' '))) { e.preventDefault(); item.click(); } });
$('#btnArtSelect').addEventListener('click', () => { artSelecting = true; updateArtSel(); });
$('#btnArtSelDone').addEventListener('click', () => { artSelecting = false; artSelected.clear(); artAnchor.id = null; updateArtSel(); });
$('#btnArtSelAll').addEventListener('click', () => {
  if (artSelected.size === artItems.length) artSelected.clear(); else for (const i of artItems) artSelected.add(i.id);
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
$('#btnArtLibrary').addEventListener('click', openArtLibrary);
$('#btnArtLib').addEventListener('click', openArtLibrary);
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
  b.id = (await saveCard(b.id, card)).id;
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

// ---------- draft persistence + keyboard ----------
const saveDraft = () => localStorage.setItem('card-studio-draft', JSON.stringify(state));
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); $('#btnSave').click(); }
});
window.addEventListener('beforeunload', saveDraft);

// ---------- start ----------
(async () => {
  try { config = await (await api('/api/config')).json(); } catch (e) { status(esc(`Server not reachable: ${e.message}`), 'error'); }
  try { const d = JSON.parse(localStorage.getItem('card-studio-draft') || 'null'); if (d?.card) state = { warnings: [], renderNotes: [], ...d, card: { ...BLANK(), ...d.card } }; } catch {}
  view = state.card.sourceId ? 'split' : 'new';
  fillForm(); showNotes(); render();
})();
