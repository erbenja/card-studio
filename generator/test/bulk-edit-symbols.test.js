// Browser test: the bulk Edit dialog's Set code box (the typed Set's Assigned symbol in a slot) and Own symbol control
// (one control whose menu holds Choose / Upload / Use default), as in the editor. Driven like a user in Chrome. Skips
// without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, browserTestSkip, openStudioPage } from './studio-helper.js';

const skip = await browserTestSkip();

/** Saved cards [name, Set code], and the Studio's page with every card selected in the Table view and bulk Edit open. */
async function bulkEditWith(t, cards, settings = {}) {
  const studio = await startStudio({ settings: { libView: 'table', ...settings } });
  t.after(studio.stop);
  const ids = [];
  for (const [name, set] of cards) {
    const card = { name, mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'C', set } };
    const r = await studio.json('/api/cards', { method: 'POST', body: { card } });
    assert.equal(r.status, 200);
    ids.push(r.body.id);
  }
  const { page, errors, close } = await openStudioPage(studio);
  t.after(close);
  await page.waitForSelector('#library[open] #libRows tr[data-id]');
  await page.check('#libTableAll');
  await page.click('#btnLibSelEdit');
  await page.waitForSelector('#bulkDlg[open]');
  return { studio, page, errors, ids };
}

/** Where the bulk Edit dialog's rows are: every label and field, relative to the dialog. */
const dialogLayout = (page) => page.$eval('#bulkForm', (f) => {
  const d = f.closest('dialog').getBoundingClientRect();
  return [...f.children].filter((el) => !el.matches('[popover]')).map((el) => { const r = el.getBoundingClientRect(); return [r.left - d.left, r.top - d.top, r.width, r.height]; });
});

test('bulk Edit Set code: the slot in the box follows the typed code and assigns its symbol', { skip, timeout: 180_000 }, async (t) => {
  const { page, errors } = await bulkEditWith(t, [['One', 'AAA'], ['Two', 'BBB']], { assignedSymbols: { AAA: 'zesty/zest-z' } });
  const slot = page.locator('#btnBulkSetSymbol'), code = page.locator('#bulkForm input[name="set"]');
  const slotImg = () => slot.evaluate((b) => { const i = b.querySelector('img'); return getComputedStyle(i).visibility === 'visible' ? i.getAttribute('src') : null; });

  // one box, like the editor's: the slot on the left, the code on the right, on one line; in the field column
  const g = await page.$eval('#btnBulkSetSymbol', (s) => {
    const r = (el) => el.getBoundingClientRect().toJSON(), box = s.parentElement, input = box.querySelector('input[name="set"]');
    return { box: r(box), slot: r(s), input: input ? r(input) : null, label: r(document.querySelector('#bulkForm [data-f="set"]').closest('label')), sameLook: box.classList.contains('set-code-box') };
  });
  assert.ok(g.input && g.sameLook, 'the slot and the code share one Set code box');
  for (const k of ['slot', 'input']) assert.ok(g[k].left >= g.box.left - 0.5 && g[k].right <= g.box.right + 0.5 && g[k].top >= g.box.top - 0.5 && g[k].bottom <= g.box.bottom + 0.5, `${k} inside the box: ${JSON.stringify(g)}`);
  assert.ok(g.slot.right <= g.input.left + 0.5, 'the slot is left of the code');
  assert.ok(Math.abs((g.slot.top + g.slot.height / 2) - (g.input.top + g.input.height / 2)) < 1, 'centered on one line');
  assert.ok(g.box.left > g.label.right, 'in the field column, right of its label');

  // empty: disabled; a code with an Assigned symbol shows it; one without, an empty slot; the dialog doesn't move
  const before = await dialogLayout(page);
  assert.ok(await slot.isDisabled());
  assert.equal(await slot.getAttribute('aria-label'), 'Set symbol: none');
  await code.fill('aaa');
  assert.ok(await slot.isEnabled());
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#btnBulkSetSymbol img')).visibility === 'visible');
  assert.match(await slotImg(), /zest-z/);
  assert.match(await slot.getAttribute('aria-label'), /^Set symbol: /);
  assert.ok(await page.locator('#bulkForm [data-f="set"]').isChecked(), 'typing ticks the field, as before');
  await code.fill('CCC');
  assert.equal(await slotImg(), null);
  assert.ok(await slot.evaluate((b) => b.classList.contains('empty')));
  assert.deepEqual(await dialogLayout(page), before, 'nothing in the dialog moves as the slot follows the code');

  // a click opens the picker for the typed Set over the dialog; choosing assigns it, and bulk Edit stays open
  await slot.click();
  await page.waitForSelector('#symDlg[open]');
  assert.equal(await page.textContent('#symTitle'), 'Symbol for set CCC');
  await page.click('#symGrid .sym-opt[data-id="zesty/wedge"]');
  await page.waitForFunction(() => /wedge/.test(document.querySelector('#btnBulkSetSymbol img').getAttribute('src') || ''));
  assert.ok(await page.$eval('#bulkDlg', (d) => d.open), 'bulk Edit stays open');
  assert.equal(await code.inputValue(), 'CCC');

  assert.deepEqual(errors, []);
});

test('bulk Edit Own symbol: one control with a menu, the Assigned-symbol note in it, and Apply sets each card\'s Own symbol', { skip, timeout: 180_000 }, async (t) => {
  const { studio, page, errors, ids } = await bulkEditWith(t, [['One', 'AAA'], ['Two', 'BBB']], { assignedSymbols: { AAA: 'zesty/zest-z' } });
  const own = page.locator('#btnBulkOwnSymbol'), menu = page.locator('#bulkOwnSymbolMenu');
  const ticked = () => page.locator('#bulkForm [data-f="symbol"]').isChecked();
  const name = () => own.locator('.own-name').textContent();
  const menuItems = () => menu.locator('.menu-item').evaluateAll((bs) => bs.filter((b) => !b.hidden).map((b) => [b.querySelector('b').textContent.trim(), b.querySelector('span').textContent.trim()]));
  const openMenu = async () => { await own.click(); await page.waitForSelector('#bulkOwnSymbolMenu:popover-open'); };

  // the editor's control, in the field column of the Own symbol row, as tall as the Set code box
  const g = await page.$eval('#btnBulkOwnSymbol', (b) => {
    const r = (el) => el.getBoundingClientRect().toJSON();
    return { own: r(b), box: r(document.querySelector('#btnBulkSetSymbol').parentElement), label: r(document.querySelector('#bulkForm [data-f="symbol"]').closest('label')), cls: b.className };
  });
  assert.match(g.cls, /\bown-symbol\b/);
  assert.ok(Math.abs(g.own.height - g.box.height) < 1, `as tall as the Set code box: ${JSON.stringify(g)}`);
  assert.ok(Math.abs(g.own.left - g.box.left) < 1, 'lined up with the Set code box');
  assert.ok(Math.abs((g.own.top + g.own.height / 2) - (g.label.top + g.label.height / 2)) < 1, 'on its label\'s row');
  assert.match(await name(), /^Default/, 'shows what will be applied: the Default symbol at first');
  assert.match(await own.getAttribute('aria-label'), /^Own symbol: Default/);
  assert.equal(await own.locator('.own-name').evaluate((e) => getComputedStyle(e).textOverflow), 'ellipsis');
  assert.ok(!(await ticked()));

  // the menu: the note on the selected cards in sets with an Assigned symbol, then Choose / Upload / Use default
  const before = await dialogLayout(page);
  await openMenu();
  assert.match(await menu.locator('.menu-note').textContent(), /^1 of 2 cards are in sets with an Assigned symbol and keep showing it/);
  const items = await menuItems();
  assert.deepEqual(items.slice(0, 2), [['Choose', 'A Set symbol for each selected card'], ['Upload', 'An image of your own, for each selected card']]);
  assert.equal(items[2][0], 'Use default');
  assert.match(items[2][1], /^Show the Default symbol \(now: .+\)$/);
  // Esc closes only the menu
  await page.keyboard.press('Escape');
  assert.ok(!(await menu.isVisible()));
  assert.ok(await page.$eval('#bulkDlg', (d) => d.open), 'bulk Edit stays open');

  // Choose: the picker for the selected cards; the choice ticks the field and the control shows it
  await openMenu();
  await menu.getByRole('button', { name: /Choose/ }).click();
  await page.waitForSelector('#symDlg[open]');
  assert.equal(await page.textContent('#symTitle'), 'Own symbol of 2 cards');
  const wedge = (await page.textContent('#symGrid .sym-opt[data-id="zesty/wedge"] .sym-title')).trim();
  await page.click('#symGrid .sym-opt[data-id="zesty/wedge"]');
  await page.waitForSelector('#symDlg:not([open])', { state: 'attached' });
  assert.ok(await ticked(), 'picking an item ticks the Own symbol field');
  assert.equal((await name()).trim(), wedge);
  assert.equal(await own.getAttribute('aria-label'), `Own symbol: ${wedge}`);
  assert.ok((await own.getAttribute('title')).includes(wedge), 'the tooltip names it in full');
  assert.deepEqual(await dialogLayout(page), before, 'nothing in the dialog moves when the symbol changes');

  // Use default: back to the Default symbol, still ticked; Upload opens the file picker
  await openMenu();
  await menu.getByRole('button', { name: /Use default/ }).click();
  assert.ok(!(await menu.isVisible()), 'the menu closes when an item is picked');
  assert.match(await name(), /^Default/);
  assert.ok(await ticked());
  await openMenu();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menu.getByRole('button', { name: /Upload/ }).click()]);
  assert.ok(chooser);

  // moving every card to a Set with an Assigned symbol: the note says all of them
  await page.fill('#bulkForm input[name="set"]', 'AAA');
  await page.keyboard.press('Escape'); // closes the Set code's suggestions
  await openMenu();
  assert.match(await menu.locator('.menu-note').textContent(), /^All 2 cards are in sets with an Assigned symbol/);
  await page.keyboard.press('Escape');
  await page.uncheck('#bulkForm [data-f="set"]');

  // Apply sets each selected card's Own symbol
  await openMenu();
  await menu.getByRole('button', { name: /Choose/ }).click();
  await page.waitForSelector('#symDlg[open]');
  await page.click('#symGrid .sym-opt[data-id="zesty/wedge"]');
  await page.waitForSelector('#symDlg:not([open])', { state: 'attached' });
  await page.click('#bulkApply');
  await page.waitForSelector('#bulkDlg:not([open])', { state: 'attached' });
  for (const id of ids) {
    await page.waitForFunction(async (id) => (await (await fetch(`/api/cards/${id}`)).json()).card.setSymbolPreset === 'zesty/wedge', id);
    const { card } = (await studio.json(`/api/cards/${id}`)).body;
    assert.equal(card.setSymbolPreset, 'zesty/wedge');
  }

  assert.deepEqual(errors, []);
});
