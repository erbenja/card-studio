// Browser test: changing an Assigned symbol (the Set symbol button beside the Set code) or the Default symbol (Settings
// menu) re-renders the cards whose image now shows an old symbol in the background, without the re-render dialog, and
// only those cards. Driven like a user in Chrome. Skips without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, hasChrome, openStudioPage } from './studio-helper.js';

const chrome = await hasChrome();

test('symbol changes start the background re-render without a prompt', { skip: !chrome && 'needs Google Chrome', timeout: 300_000 }, async (t) => {
  const studio = await startStudio();
  t.after(studio.stop);
  const [own, assigned, newDefault] = (await studio.json('/api/set-symbols')).body.map((d) => d.id);
  assert.ok(own && assigned && newDefault, 'at least three Set symbols ship');

  const card = (name, set, preset = null) => ({ name, mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'R', set }, setSymbolPreset: preset });
  const save = async (c) => { const r = await studio.json('/api/cards', { method: 'POST', body: { card: c } }); assert.equal(r.status, 200); return r.body.id; };
  const abc = [await save(card('Abc one', 'ABC', own)), await save(card('Abc two', 'ABC', own))];
  await save(card('Xyz own', 'XYZ', own));                                   // its own symbol: no change touches it
  const usesDefault = [await save(card('Def one', 'DEF')), await save(card('Def two', 'DEF'))]; // "Use default"
  const status = async () => (await studio.json('/api/rerender')).body;
  assert.equal((await status()).outdated, 0);

  const { page, errors, close } = await openStudioPage(studio);
  t.after(close);
  await page.waitForSelector('#library[open]');
  await page.click('#btnLibClose');

  const imageSymbols = async () => Object.fromEntries((await studio.json('/api/cards')).body.map((c) => [c.id, c.renderSymbol]));
  /** After `change` (a symbol change in the page): the job started with exactly `ids` and no dialog asked; waits for it to end, then only
   *  `ids` show another symbol in their image. */
  let lastJob = (await status()).job?.id || 0;
  const expectQuietRerender = async (ids, what, change) => {
    const before = await imageSymbols();
    await change();
    let st = await status();
    for (let i = 0; (st.job?.id || 0) <= lastJob && i < 50; i++) { await new Promise((r) => setTimeout(r, 100)); st = await status(); }
    assert.ok((st.job?.id || 0) > lastJob, `a re-render job started after ${what}`);
    lastJob = st.job.id;
    assert.equal(st.job.total, ids.length, `only the cards showing an old symbol are queued after ${what}`);
    assert.ok(st.waiting.every((id) => ids.includes(id)), `queued after ${what}: ${st.waiting}`);
    assert.equal(await page.$('#rerenderDlg[open]'), null, `no re-render dialog after ${what}`);
    while ((st = await status()).job.running) await new Promise((r) => setTimeout(r, 200));
    assert.equal(st.outdated, 0, `every card current after ${what}`);
    assert.equal(st.job.failed, 0);
    assert.equal(await page.$('#rerenderDlg[open]'), null, `no re-render dialog once the job ended after ${what}`);
    const after = await imageSymbols();
    assert.deepEqual(Object.keys(before).filter((id) => after[id] !== before[id]).sort(), [...ids].sort(), `re-rendered after ${what}`);
  };

  // an Assigned symbol for ABC, from the Set symbol button beside the editor's Set code
  await page.fill('#fieldSet', 'ABC');
  await page.click('#btnSetSymbol');
  await page.waitForSelector('#symDlg[open]');
  assert.equal(await page.textContent('#symTitle'), 'Symbol for set ABC');
  await expectQuietRerender(abc, 'assigning a symbol to ABC', () => page.click(`#symGrid .sym-opt[data-id="${assigned}"]`));
  await page.fill('#fieldSet', ''); // the editor's card leaves ABC, so it doesn't count below

  // the Default symbol, from the Settings menu: only the cards set to "Use default"
  await page.click('#btnMore');
  await page.click('#menuDefaultSymbol');
  await page.waitForSelector('#symDlg[open]');
  assert.equal(await page.textContent('#symTitle'), 'Default symbol');
  await expectQuietRerender(usesDefault, 'changing the Default symbol', () => page.click(`#symGrid .sym-opt[data-id="${newDefault}"]`));

  assert.deepEqual(errors, []);
});
