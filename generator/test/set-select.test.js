// Browser test: the Card library's Set dropdown (ui/set-select.js), driven like a user in Chrome. Skips without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, browserTestSkip, openStudioPage } from './studio-helper.js';

const skip = await browserTestSkip();

test('Card library Set dropdown: Assigned symbols, keyboard, type-to-jump, Esc and a click outside', { skip, timeout: 180_000 }, async (t) => {
  const studio = await startStudio({ settings: { assignedSymbols: { AAA: 'zesty/zest-z' } } });
  t.after(studio.stop);
  const card = (name, set, extra = {}) => ({ name, mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'C', set }, ...extra });
  for (const c of [card('One', 'AAA'), card('Two', 'AAA'), card('Three', 'BBB', { setSymbolPreset: 'zesty/wedge' })]) {
    assert.equal((await studio.json('/api/cards', { method: 'POST', body: { card: c } })).status, 200);
  }

  const { page, errors, close } = await openStudioPage(studio);
  t.after(close);
  // the Card library is where the Studio opens
  await page.waitForSelector('#library[open] #libSet [role=option]', { state: 'attached' });
  const btn = page.locator('#libSet button'), list = page.locator('#libSet [role=listbox]');
  const value = () => page.$eval('#libSet', (el) => el.value);
  const shown = () => page.locator('#libGrid .lib-item').count();
  const neighbour = () => page.$eval('#libSortSel', (el) => el.getBoundingClientRect().left);
  const left0 = await neighbour();

  // a Set with an Assigned symbol shows it (loaded); a Set without one, and All sets, show none
  await page.waitForSelector('#libSet [role=option] img', { state: 'attached' }); // once the Set symbols are loaded
  const rows = await page.$$eval('#libSet [role=option]', (lis) => lis.map((li) => [li.querySelector('.set-select-label').textContent, li.querySelector('.set-select-count').textContent, !!li.querySelector('img')]));
  assert.deepEqual(rows, [['All sets', '3', false], ['AAA', '2', true], ['BBB', '1', false]]);
  await page.waitForFunction(() => [...document.querySelectorAll('#libSet [role=option] img')].every((i) => i.complete && i.naturalWidth > 0));

  // keyboard: Enter opens, Down moves, Enter chooses; the filter follows
  await btn.focus();
  await page.keyboard.press('Enter');
  assert.equal(await btn.getAttribute('aria-expanded'), 'true');
  assert.ok(await list.isVisible());
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await value(), 'AAA');
  assert.equal(await btn.getAttribute('aria-expanded'), 'false');
  assert.equal(await shown(), 2);
  assert.equal(await neighbour(), left0, 'the controls beside the dropdown do not move');

  // type the first letters of a Set code to jump to it
  await page.keyboard.press('b');
  await page.keyboard.press('Enter');
  assert.equal(await value(), 'BBB');
  assert.equal(await shown(), 1);

  // Esc closes only the dropdown, not the Card library
  await page.keyboard.press('Alt+ArrowDown');
  assert.ok(await list.isVisible());
  await page.keyboard.press('Escape');
  assert.ok(!(await list.isVisible()));
  assert.ok(await page.$eval('#library', (d) => d.open), 'the Card library stays open');
  assert.equal(await value(), 'BBB');

  // a click outside closes it without choosing
  await btn.click();
  assert.ok(await list.isVisible());
  await page.click('#library h2');
  assert.ok(!(await list.isVisible()));
  assert.ok(await page.$eval('#library', (d) => d.open));
  assert.equal(await value(), 'BBB');

  // a click on a row chooses it
  await btn.click();
  await list.getByRole('option', { name: /All sets/ }).click();
  assert.equal(await value(), '*');
  assert.equal(await shown(), 3);
  assert.equal(await neighbour(), left0);

  assert.deepEqual(errors, []);
});

test('Card library Set box: the Set symbol slot inside it assigns, changes and removes the picked Set\'s symbol', { skip, timeout: 180_000 }, async (t) => {
  const studio = await startStudio();
  t.after(studio.stop);
  const card = (name, set) => ({ name, mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'C', set } });
  for (const c of [card('One', 'AAA'), card('Two', '')]) assert.equal((await studio.json('/api/cards', { method: 'POST', body: { card: c } })).status, 200);
  const { page, errors, close } = await openStudioPage(studio);
  t.after(close);
  await page.waitForSelector('#library[open] #libSet [role=option]', { state: 'attached' });
  const slot = page.locator('#btnLibSetSymbol');
  const slotImg = () => slot.evaluate((b) => { const i = b.querySelector('img'); return getComputedStyle(i).visibility === 'visible' ? i.getAttribute('src') : null; });
  const pick = async (name) => { await page.click('#libSet button'); await page.locator('#libSet [role=option]', { hasText: name }).click(); };
  const others = () => page.$eval('#library .lib-head', (h) => [...h.querySelectorAll('#libSearch, #libSortSel, #libSet')].map((el) => el.getBoundingClientRect().toJSON()));

  // one box: the slot on the left, the dropdown filling the rest, on one line; no separate Set symbol button
  const g = await page.$eval('#btnLibSetSymbol', (s) => {
    const r = (el) => el.getBoundingClientRect().toJSON(), box = s.parentElement, dd = box.querySelector('#libSet');
    return { box: r(box), slot: r(s), dd: dd ? r(dd) : null, ddBorder: dd && getComputedStyle(dd.querySelector('button')).borderTopStyle };
  });
  assert.ok(g.dd, 'the slot and the Set dropdown share one box');
  for (const k of ['slot', 'dd']) assert.ok(g[k].left >= g.box.left - 0.5 && g[k].right <= g.box.right + 0.5 && g[k].top >= g.box.top - 0.5 && g[k].bottom <= g.box.bottom + 0.5, `${k} inside the box: ${JSON.stringify(g)}`);
  assert.ok(g.slot.right <= g.dd.left + 0.5, 'the slot is left of the dropdown');
  assert.ok(Math.abs((g.slot.top + g.slot.height / 2) - (g.dd.top + g.dd.height / 2)) < 1, 'centered on one line');
  assert.equal(g.ddBorder, 'none', 'the dropdown has no border of its own');
  assert.equal(await page.locator('#library .set-sym-btn').count(), 0, 'no separate Set symbol button');

  // All sets: the slot is there but disabled, and says why
  const before = await others();
  assert.ok(await slot.isVisible());
  assert.ok(await slot.isDisabled());
  assert.match(await slot.getAttribute('title'), /one set/i);
  // a Set without an Assigned symbol: enabled, an empty dashed slot; nothing in the header moves
  await pick('AAA');
  assert.ok(await slot.isEnabled());
  assert.equal(await slotImg(), null);
  assert.ok(await slot.evaluate((b) => b.classList.contains('empty')));
  assert.equal(await slot.getAttribute('aria-label'), 'Set symbol: none');
  assert.deepEqual(await others(), before, 'nothing in the header moves when a Set is picked');
  // Tab goes from the slot to the dropdown
  await slot.focus();
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => document.activeElement === document.querySelector('#libSet button')));

  // Enter on the slot opens the picker for the Set; choosing assigns it: the slot and the dropdown's row show it
  await slot.focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('#symDlg[open]');
  assert.equal(await page.textContent('#symTitle'), 'Symbol for set AAA');
  await page.click('#symGrid .sym-opt[data-id="zesty/zest-z"]');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#btnLibSetSymbol img')).visibility === 'visible');
  assert.match(await slotImg(), /zest-z/);
  assert.match(await slot.getAttribute('aria-label'), /^Set symbol: /);
  assert.match(await page.$eval('#libSet [role=option][aria-selected=true] img', (i) => i.getAttribute('src')), /zest-z/);
  assert.deepEqual(await others(), before);

  // removing it empties the slot
  await slot.click();
  await page.waitForSelector('#symDlg[open]');
  await page.click('#symGrid .sym-opt[data-id=""]');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#btnLibSetSymbol img')).visibility === 'hidden');
  assert.ok(await slot.evaluate((b) => b.classList.contains('empty')));
  assert.equal(await page.locator('#libSet [role=option][aria-selected=true] img').count(), 0);

  // No set code: disabled again
  await pick('No set code');
  assert.ok(await slot.isDisabled());
  assert.deepEqual(await others(), before);

  assert.deepEqual(errors, []);
});
