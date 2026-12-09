// Browser test: the Card library's Set dropdown (ui/set-select.js), driven like a user in Chrome. Skips without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, hasChrome, openStudioPage } from './studio-helper.js';

const chrome = await hasChrome();

test('Card library Set dropdown: Assigned symbols, keyboard, type-to-jump, Esc and a click outside', { skip: !chrome && 'needs Google Chrome', timeout: 180_000 }, async (t) => {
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
