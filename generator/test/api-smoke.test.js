// End-to-end: starts the Studio on a temporary workspace and exercises every endpoint.
// Uses the renderer the developer switch picks (CARD_RENDERER; Card Conjurer needs Chrome), and only the templates it
// can draw; the extract step also needs the OCR helper (skipped without it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import sharp from 'sharp';
import { startStudio } from './studio-helper.js';
import { rendererTemplates } from '../src/renderers/index.js';

/** Whether the renderer the Studio uses can draw a template (the built-in one doesn't draw every template yet). */
const draws = (template) => rendererTemplates().includes(template);

/**
 * Structured noise: correlates well with itself after scaling, nothing else in the library looks like it.
 * Seeded, so every run renders and OCRs the same card (sharp's own noise differs per run, and so did OCR on Windows).
 */
const testArt = () => {
  let seed = 0x5eed;
  const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; // mulberry32
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const raw = Buffer.alloc(160 * 120 * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = Math.max(0, Math.min(255, Math.round(128 + 70 * gauss())));
  return sharp(raw, { raw: { width: 160, height: 120, channels: 3 } }).resize(1600, 1200, { kernel: 'cubic' }).blur(6).png().toBuffer();
};

test('studio API', { timeout: 180_000 }, async (t) => {
  const studio = await startStudio();
  const { port } = studio;
  t.after(studio.stop);
  const { url, json } = studio;

  const config = (await json('/api/config')).body;
  assert.deepEqual(Object.keys(config.templates), ['regular', 'borderless', 'token', 'token-full', 'token-borderless']);
  // the version: from package.json, in /api/config and stamped into the page (no placeholder left)
  const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(config.version, version);
  const page = await (await fetch(url('/'))).text();
  assert.ok(page.includes(`<meta name="app-version" content="${version}">`) && page.includes(`/ui/app.js?v=${version}`));
  assert.ok(!page.includes('%VERSION%'));
  const changelog = (await json('/api/changelog')).body; // What's new: the repo's CHANGELOG.md
  assert.equal(changelog.version, version);
  assert.match(changelog.text, /^# Changelog/);
  assert.equal((await json('/api/nothing')).status, 404);
  // DNS rebinding: a request carrying a foreign Host header is refused
  const hostStatus = (host) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: '/api/config', headers: { Host: host } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject));
  assert.equal(await hostStatus('evil.example:' + port), 403);
  assert.equal(await hostStatus('localhost:' + port), 200);

  // preferences: stored in the workspace, so they outlive the port (the desktop app gets a new one at every start)
  // (a new workspace starts with empty Remembered values, filled once from its saved cards: none)
  const remembered = { rememberedValues: { set: [], language: [], artist: [], copyright: [] }, rememberedValuesFilled: true };
  assert.deepEqual((await json('/api/settings')).body, remembered);
  assert.deepEqual((await json('/api/settings', { method: 'POST', body: { libView: 'table', libHiddenColumns: ['flavor', 'note'] } })).body,
    { ...remembered, libView: 'table', libHiddenColumns: ['flavor', 'note'] });
  assert.deepEqual((await json('/api/settings', { method: 'POST', body: { libView: null } })).body, { ...remembered, libHiddenColumns: ['flavor', 'note'] });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(studio.ws, 'settings.json'), 'utf8')), { ...remembered, libHiddenColumns: ['flavor', 'note'] });
  assert.equal((await json('/api/settings', { method: 'POST', body: ['x'] })).status, 400);
  assert.equal((await json('/api/settings', { method: 'POST', body: { '../x': 1 } })).status, 400);

  const art = await testArt();
  const up = await json('/api/upload?name=art.png', { method: 'POST', body: art });
  assert.equal(up.status, 200); assert.match(up.body.id, /^[a-f0-9]{32}\.png$/);
  assert.equal((await json('/api/upload?name=a.txt', { method: 'POST', body: Buffer.from('x') })).status, 415);
  assert.equal((await json('/api/upload?name=a.png', { method: 'POST', body: Buffer.from('x') })).status, 415);
  assert.equal((await json(`/api/file/${up.body.id}`)).body.length, art.length);

  // render + save a card with that art
  const card = { name: 'Test Drake', mana: '{2}{U}', type: 'Creature — Drake', oracle: 'Flying', flavor: '', pt: '2/2', template: 'regular',
    artId: up.body.id, artMode: 'fit', artScale: 1, artOffsetX: 0, artOffsetY: 0, footerOn: true, footer: {} };
  // The renders below don't depend on each other: start them all at once, the Studio's renderers (--jobs) share them.
  const render = (c) => json('/api/render', { method: 'POST', body: { card: { ...card, ...c } } });
  const longRules = 'Flying\nWhenever another Zesty creature you control enters, put a +1/+1 counter on it and scry 1.\nAt the beginning of your end step, create a 1/1 green Zesty Human creature token with lifelink and haste. Then you gain one life for each Zesty creature you control this turn.';
  const tokens = [{ pt: '1/1', tokenColor: 'G' }, { pt: '', tokenColor: 'A' }, { pt: '3/3', tokenColor: 'M', footer: { rarity: 'R' } }];
  const [preview, ptLong, ptNone, snow, gold, hybrid, rareRender, czechRender, turkishRender, latinRender, longName, ...rest] = await Promise.all([
    render({}),
    render({ oracle: longRules, pt: '4/4' }),
    render({ oracle: longRules, pt: '' }),
    // "Snow" in the type line made Card Conjurer ask for snow frames that aren't bundled (render failed)
    render({ type: 'Snow Creature — Zesty Snowman' }),
    render({ mana: '{2}{G}{W/P}', type: 'Creature — Elf' }),
    render({ mana: '{2}{G/W}{G/W}', type: 'Creature — Elf' }),
    render({ mana: '{1}{U}{R}', type: 'Creature — Elf', footerOn: true, footer: { ...card.footer, rarity: 'R' } }),
    render({ oracle: 'řěžčťďňůý ŘĚŽČŤĎŇŮÝ', flavor: '', pt: '' }),
    render({ oracle: 'ğşİ ĞŞİ ğşğ ĞŞĞ şğİ ŞĞŞ', flavor: '', pt: '' }),
    render({ oracle: 'rezctdnuy REZCTDNUY', flavor: '', pt: '' }),
    render({ name: 'Zlatan, Fairhair the Unbelievably Zesty', mana: '{3}{W}{U}{B}{R}{G}' }),
    // enchantment creatures use Card Conjurer's Nyx frames (bundled in the compact copy); a hybrid one asks for a Nyx
    // frame Card Conjurer doesn't have (m15FrameLNyx.png) and gets the plain one
    ...['{2}{W}', '{G/W}{G/W}'].map((mana) => render({ mana, type: 'Enchantment Creature — Nymph' })),
    // tokens: the token frame renders (with and without P/T, rare with a holo stamp)
    ...(draws('token') ? tokens : []).map((tok) => render({ mana: '', template: 'token', type: 'Token Creature — Zesty Human', ...tok })),
  ]);
  for (const r of [preview, ptLong, ptNone, snow, gold, hybrid, rareRender, czechRender, turkishRender, latinRender, longName, ...rest]) {
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png');
  }
  // the name is fitted beside the mana cost: a short one stays full size, a long one shrinks and is reported
  // rules text stays out of the P/T box: a long last line makes the text fit above it; short text keeps the box
  const layoutOf = (r) => JSON.parse(r.headers.get('X-Render-Layout'));
  assert.equal(layoutOf(preview).ptAvoided, false);
  assert.equal(layoutOf(ptLong).ptAvoided, true);
  assert.equal(layoutOf(ptNone).ptAvoided, false);
  // rules text yields token cards
  assert.deepEqual((await json('/api/tokens/parse', { method: 'POST', body: { text: 'create a 1/1 green Zesty Human creature token with lifelink' } })).body.map((t) => [t.name, t.type, t.pt, t.tokenColor, t.oracle]),
    [['Zesty Human', 'Token Creature — Zesty Human', '1/1', 'G', 'Lifelink']]);
  // red minus blue in a small patch of a render
  const redness = async (png, left, top, size) => {
    const { data } = await sharp(png).extract({ left, top, width: size, height: size }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let r = 0, b = 0; for (let i = 0; i < data.length; i += 3) { r += data[i]; b += data[i + 2]; }
    return (r - b) / (data.length / 3);
  };
  // frame color as on printed cards: gold for {G}{W/P} (Phyrexian mana is not hybrid), neutral silver bars for hybrid.
  // Sampled on the type bar, left of the text; gold is clearly more red than blue, silver is not.
  assert.ok(await redness(gold.body, 70, 1600, 20) > 40, 'green-white with Phyrexian mana gets the gold frame');
  assert.ok(await redness(hybrid.body, 70, 1600, 20) < 25, 'hybrid gets the neutral bars');
  // holo stamp tab on a two-color rare: split like the pinline it belongs to (blue left, red right), not gold
  assert.ok(await redness(rareRender.body, 898, 2585, 4) < -60, 'left half of the stamp tab is blue');
  assert.ok(await redness(rareRender.body, 1108, 2585, 4) > 60, 'right half of the stamp tab is red');
  // holo stamp oval: blank by default; holoStamp 'design' draws Card Conjurer's holo pattern in it (more ink in the oval)
  const ovalInk = async (png) => {
    const { data } = await sharp(png).extract({ left: 935, top: 2588, width: 140, height: 70 }).greyscale().raw().toBuffer({ resolveWithObject: true });
    let sum = 0; for (const v of data) sum += Math.abs(v - data[0]); return sum / data.length;
  };
  const rareDesign = await render({ mana: '{1}{U}{R}', type: 'Creature — Elf', footerOn: true, footer: { ...card.footer, rarity: 'R' }, holoStamp: 'design' });
  assert.equal(rareDesign.status, 200);
  assert.ok(await ovalInk(rareDesign.body) > (await ovalInk(rareRender.body)) + 10, 'the holo stamp with design has a pattern in the oval');
  // holoStamp 'none': a rare without the stamp tab and oval, drawn there exactly like an uncommon
  const stampArea = async (png) => sharp(png).extract({ left: 860, top: 2530, width: 290, height: 150 }).raw().toBuffer();
  const rareNone = await render({ mana: '{1}{U}{R}', type: 'Creature — Elf', footerOn: true, footer: { ...card.footer, rarity: 'R' }, holoStamp: 'none' });
  const uncommon = await render({ mana: '{1}{U}{R}', type: 'Creature — Elf', footerOn: true, footer: { ...card.footer, rarity: 'U' } });
  assert.equal(rareNone.status, 200);
  assert.ok((await stampArea(rareNone.body)).equals(await stampArea(uncommon.body)), 'holoStamp none draws no stamp');
  assert.ok(!(await stampArea(rareRender.body)).equals(await stampArea(uncommon.body)), 'the stamp area check sees the stamp');
  // Czech and Turkish letters in the rules font: MPlantin drew ř ě ž č ť ď ň ů ý ğ ş İ blank (tools/patch-card-fonts.py
  // adds them). Rules text made only of those letters must put ink in the text box, as much as plain letters do.
  const rulesInk = async (png) => {
    const { data } = await sharp(png).extract({ left: 140, top: 1800, width: 1700, height: 500 }).greyscale().raw().toBuffer({ resolveWithObject: true });
    return data.filter((v) => v < 90).length;
  };
  const czech = await rulesInk(czechRender.body), turkish = await rulesInk(turkishRender.body), latin = await rulesInk(latinRender.body);
  assert.ok(czech > latin * 0.8, `Czech letters are drawn (dark pixels: ${czech} vs ${latin} for plain letters)`);
  assert.ok(turkish > latin * 0.8, `Turkish letters are drawn (dark pixels: ${turkish} vs ${latin} for plain letters)`);
  const notesOf = (r) => JSON.parse(decodeURIComponent(r.headers.get('X-Render-Notes')));
  assert.ok(!notesOf(preview).some((n) => n.startsWith('The name')));
  assert.match(notesOf(longName).join(' '), /The name is shrunk to \d+% to fit beside the mana cost/);
  const saved = (await json('/api/cards', { method: 'POST', body: { card } })).body;
  assert.match(saved.id, /^[a-f0-9]{16}$/);
  assert.equal((await json('/api/cards')).body.length, 1);
  assert.equal((await json(`/api/cards/${saved.id}`)).body.card.name, 'Test Drake');

  // logs: UI errors are written to the log files; the download has them plus diagnostics
  assert.deepEqual((await json('/api/logs/client', { method: 'POST', body: { level: 'error', message: 'smoke-test page error' } })).body, { ok: true });
  const logs = await json('/api/logs/download');
  assert.equal(logs.headers.get('content-type'), 'application/zip');
  const logText = logs.body.toString('latin1');
  assert.match(logText, /diagnostics\.json/); assert.match(logText, /logs\/studio-\d{4}-\d{2}-\d{2}\.log/);
  assert.match(logText, /smoke-test page error/); assert.match(logText, /"cards": 1/);
  // export: settings round-trip, and a backup with the records, the uploaded art and the render
  const exported = (await json('/api/backup/settings')).body; // JSON, parsed by the helper
  assert.equal(exported.format, 'card-studio-settings'); assert.deepEqual(exported.settings.libHiddenColumns, ['flavor', 'note']);
  assert.deepEqual((await json('/api/backup/settings', { method: 'POST', body: { ...exported, settings: { customSubtypes: ['Zesty'] } } })).body,
    { ...remembered, libHiddenColumns: ['flavor', 'note'], customSubtypes: ['Zesty'] });
  assert.equal((await json('/api/backup/settings', { method: 'POST', body: { libView: 'grid' } })).status, 400);
  const backup = (await json('/api/backup/download')).body, backupText = backup.toString('latin1');
  for (const name of ['manifest.json', 'settings.json', 'cards.json', 'art-library.json', `uploads/${up.body.id}`, `cards/${saved.id}.png`]) assert.ok(backupText.includes(name), name);
  assert.ok(backup.length > art.length, 'backup holds the uploaded art');
  const png = (await json(`/api/cards/${saved.id}/png`)).body;
  assert.equal((await sharp(png).metadata()).width, 2010);
  assert.equal((await json(`/api/cards/${saved.id}/thumb`)).headers.get('content-type'), 'image/webp');
  assert.equal((await json('/api/cards/nope')).status, 400);
  assert.equal((await json('/api/cards/0000000000000000')).status, 404);

  // art library: add, duplicate, thumb
  const lib = (await json('/api/art?name=Test%20Drake.png', { method: 'POST', body: art })).body;
  assert.equal(lib.name, 'Test Drake.png');
  assert.equal((await json('/api/art?name=again.png', { method: 'POST', body: art })).body.duplicate, true);
  assert.equal((await json('/api/art')).body.length, 1);
  assert.equal((await json(`/api/art/${lib.id}/thumb`)).headers.get('content-type'), 'image/webp');
  // art download: one original with its name, several as a ZIP
  const one = await json(`/api/art/${lib.id}/download`);
  assert.equal(one.headers.get('content-type'), 'image/png');
  assert.match(one.headers.get('content-disposition'), /filename="Test Drake\.png"/);
  assert.equal(one.body.length, art.length);
  const az = await json('/api/art/zip', { method: 'POST', body: { ids: [lib.id, 'f'.repeat(32) + '.png'] } });
  assert.equal(az.headers.get('content-type'), 'application/zip');
  assert.ok(az.body.includes(Buffer.from('Test Drake.png')));
  assert.equal((await json('/api/art/zip', { method: 'POST', body: { ids: ['f'.repeat(32) + '.png'] } })).status, 404);
  // rename art: the library and the cards using it get the new name, without a re-render (same updated)
  const artCard = (await json('/api/cards', { method: 'POST', body: { card: { ...card, artId: lib.id, artName: lib.name } } })).body;
  const beforeRename = (await json(`/api/cards/${artCard.id}`)).body;
  assert.equal((await json(`/api/art/${lib.id}/rename`, { method: 'POST', body: { name: '  Drake  over the sea ' } })).body.name, 'Drake over the sea');
  const afterRename = (await json(`/api/cards/${artCard.id}`)).body;
  assert.equal(afterRename.card.artName, 'Drake over the sea'); assert.equal(afterRename.updated, beforeRename.updated);
  assert.equal((await json(`/api/art/${lib.id}/rename`, { method: 'POST', body: { name: '   ' } })).status, 400);
  assert.equal((await json(`/api/art/${'f'.repeat(32)}.png/rename`, { method: 'POST', body: { name: 'x' } })).status, 404);
  await json(`/api/cards/${artCard.id}`, { method: 'DELETE' });
  assert.equal((await json(`/api/art/${'f'.repeat(32)}.png/download`)).status, 404);

  // the rendered card as an uploaded card image: rank, pair, extract
  const source = (await json('/api/upload?name=card.png', { method: 'POST', body: png })).body;
  const ranked = (await json('/api/art/match', { method: 'POST', body: { sourceId: source.id, template: 'regular', name: 'Test Drake' } })).body;
  assert.equal(ranked[0].id, lib.id);
  assert.equal((await json('/api/art/pair', { method: 'POST', body: { sourceId: source.id, template: 'regular', name: '' } })).body.art.id, lib.id);
  if (config.ocr) {
    const ex = (await json('/api/extract', { method: 'POST', body: { id: source.id } })).body;
    const seen = JSON.stringify({ card: ex.card, warnings: ex.warnings }); // what OCR read, for the failure message
    assert.equal(ex.card.name, 'Test Drake', seen);
    assert.equal(ex.card.oracle, 'Flying', seen);
    assert.equal(ex.art.id, lib.id);
    assert.equal(ex.librarySize, 1);
  }
  // a saved card opened from the image but without art → needsArt → pair fills it in
  const orphan = (await json('/api/cards', { method: 'POST', body: { card: { ...card, artId: null, sourceId: source.id, sourceTemplate: 'regular', artMode: 'match' } } })).body;
  assert.equal((await json('/api/cards')).body.find((c) => c.id === orphan.id).needsArt, true);
  assert.equal((await json(`/api/cards/${orphan.id}/pair`, { method: 'POST' })).body.art.id, lib.id);
  assert.equal((await json(`/api/cards/${orphan.id}`)).body.card.artId, lib.id);
  assert.equal((await json(`/api/cards/${saved.id}/pair`, { method: 'POST' })).status, 400); // not opened from an image

  // bulk edit: saved at once without rendering, then re-rendered by the background re-render job
  const before = (await json(`/api/cards/${saved.id}`)).body.updated;
  // the frame changes too, when the renderer can draw the other one
  const frameChange = draws('borderless') ? { template: 'borderless' } : {};
  assert.deepEqual((await json(`/api/cards/${saved.id}/patch`, { method: 'POST', body: { ...frameChange, footer: { set: 'tst', number: '007' } } })).body, { ok: true });
  const patchedRec = (await json(`/api/cards/${saved.id}`)).body, patched = patchedRec.card;
  if (frameChange.template) assert.equal(patched.template, 'borderless'); assert.equal(patched.footer.set, 'TST'); assert.equal(patched.footer.number, '007');
  assert.notEqual(patchedRec.updated, before);
  let rr = (await json('/api/rerender', { method: 'POST', body: { action: 'status', ids: [saved.id] } })).body;
  assert.ok(rr.pending === 1 || rr.job?.done >= 1, JSON.stringify(rr)); // queued (or already re-rendered)
  for (let i = 0; rr.job?.running && i < 600; i++) { await new Promise((r) => setTimeout(r, 100)); rr = (await json('/api/rerender')).body; }
  assert.equal(rr.outdated, 0);
  assert.equal((await json(`/api/cards/${saved.id}`)).body.renderVersion, (await json('/api/config')).body.version);
  assert.equal((await json(`/api/cards/${saved.id}/patch`, { method: 'POST', body: { template: 'weird' } })).status, 400);

  // zip
  const z = await json('/api/cards/zip', { method: 'POST', body: { ids: [saved.id, orphan.id, '0000000000000000'] } });
  assert.equal(z.headers.get('content-type'), 'application/zip');
  assert.equal(z.body.subarray(0, 2).toString(), 'PK');
  assert.equal((await json('/api/cards/zip', { method: 'POST', body: { ids: [] } })).status, 400);

  // print sheets: start a job, wait for it, download the PDF
  const printed = async (body) => {
    const start = await json('/api/cards/print', { method: 'POST', body });
    if (start.status !== 200) return start;
    for (let p; !(p = (await json(`/api/print-jobs/${start.body.id}`)).body).ready;) {
      assert.equal(p.error, null); await new Promise((r) => setTimeout(r, 50));
    }
    return json(`/api/print-jobs/${start.body.id}/pdf`);
  };
  const pdf = await printed({ ids: [saved.id, orphan.id, '0000000000000000'] });
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.body.toString('latin1'), /\/Count 1 /);
  assert.equal((await json('/api/print-jobs/0123456789abcdef')).status, 404);
  assert.equal((await json('/api/cards/print', { method: 'POST', body: { ids: [] } })).status, 400);
  assert.equal((await json('/api/cards/print', { method: 'POST', body: { ids: ['0000000000000000'] } })).status, 404);
  const gapped = await printed({ ids: [saved.id], gap: 6, cropMarks: false, copies: 7 });
  assert.match(gapped.body.toString('latin1'), /\/Count 2 /); // a 6 mm gap fits 2 x 3 per page: 7 copies -> 2 pages
  assert.equal(gapped.body.toString('latin1').match(/\/Subtype \/Image/g).length, 1); // one image, drawn 7 times
  assert.equal((await json('/api/cards/print', { method: 'POST', body: { ids: [saved.id], gap: 11 } })).status, 400);
  assert.equal((await json('/api/cards/print', { method: 'POST', body: { ids: [saved.id], copies: 0 } })).status, 400);

  // database window: read-only unless allowed
  const q = (body) => json('/api/db/query', { method: 'POST', body });
  const sel = (await q({ sql: 'SELECT id, name FROM cards WHERE id = ?', params: [saved.id] })).body;
  assert.deepEqual(sel.columns, ['id', 'name']);
  assert.equal(sel.rows[0][0], saved.id);
  assert.equal(sel.rowCount, 1);
  const blocked = await q({ sql: "UPDATE cards SET name = 'x' WHERE id = ?", params: [saved.id] });
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error, /Allow changes/);
  assert.equal((await q({ sql: 'SELEC nonsense' })).status, 400);
  assert.equal((await q({ sql: '' })).status, 400);
  const changed = (await q({ sql: "UPDATE cards SET name = name WHERE id = ?", params: [saved.id], allowWrite: true })).body;
  assert.equal(changed.changes, 1);

  assert.deepEqual((await json(`/api/art/${lib.id}`, { method: 'DELETE' })).body, { ok: true });
  assert.equal((await json(`/api/art/${lib.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await json('/api/art')).body.length, 0);
  await json(`/api/cards/${orphan.id}`, { method: 'DELETE' });
  assert.equal((await json(`/api/cards/${orphan.id}`)).status, 404);
  assert.equal((await json(`/api/cards/${orphan.id}/png`)).status, 404);
  assert.equal((await json('/api/cards')).body.length, 1);
});
