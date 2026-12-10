// Browser test: the Card library's Table view shows a Set's Assigned symbol and a card's Own symbol as the editor does: each Set
// code cell is a Set code box with the Set symbol slot on its left, and the Own symbol column holds the editor's control
// (one button whose menu holds Choose / Upload / Use default), saved at once like a cell. Driven like a user in Chrome.
// Skips without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, browserTestSkip, openStudioPage } from './studio-helper.js';

const skip = await browserTestSkip();

/** Saved cards [name, Set code, own choice?], and the Studio's page showing them in the Table view, sorted by name. */
async function tableWith(t, cards, settings = {}) {
  const studio = await startStudio({ settings: { libView: 'table', libSort: { key: 'name', dir: 1 }, ...settings } });
  t.after(studio.stop);
  const ids = {};
  for (const [name, set, own = {}] of cards) {
    const card = { name, mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'C', set }, ...own };
    const r = await studio.json('/api/cards', { method: 'POST', body: { card } });
    assert.equal(r.status, 200);
    ids[name] = r.body.id;
  }
  const { page, errors, close } = await openStudioPage(studio);
  t.after(close);
  await page.waitForSelector('#library[open] #libRows tr[data-id]');
  const row = (name) => page.locator(`#libRows tr[data-id="${ids[name]}"]`);
  return { studio, page, errors, ids, row };
}
const savedCard = async (studio, id) => (await studio.json(`/api/cards/${id}`)).body.card;
/** The slot's shown symbol (its image's src), or null when it is empty. */
const slotImg = (slot) => slot.evaluate((b) => { const i = b.querySelector('img'); return getComputedStyle(i).visibility === 'visible' ? i.getAttribute('src') : null; });

test('Table Set code cells: the slot on the left of the code shows, follows and assigns the Set\'s Assigned symbol', { skip, timeout: 180_000 }, async (t) => {
  const { page, errors, ids, row } = await tableWith(t, [['Alpha', 'AAA'], ['Beta', 'BBB'], ['Gamma', ''], ['Delta', 'BBB']],
    { assignedSymbols: { AAA: 'zesty/zest-z' } });
  const slot = (name) => row(name).locator('.c-set .set-slot'), code = (name) => row(name).locator('input[data-k="footer.set"]');
  const rowHeight = () => row('Alpha').evaluate((tr) => tr.getBoundingClientRect().height);

  // one Set code box: the slot left of the code, centered on one line; the row is as tall as one with a plain text cell
  const g = await row('Alpha').locator('.c-set').evaluate((td) => {
    const r = (el) => el.getBoundingClientRect().toJSON(), box = td.querySelector('.set-code-box');
    return box && { box: r(box), slot: r(box.querySelector('.set-slot')), input: r(box.querySelector('input')), name: r(td.closest('tr').querySelector('input[data-k="name"]')) };
  });
  assert.ok(g, 'the cell holds a Set code box');
  assert.ok(g.slot.right <= g.input.left + 0.5, 'the slot is left of the code');
  assert.ok(Math.abs((g.slot.top + g.slot.height / 2) - (g.input.top + g.input.height / 2)) < 1, 'centered on one line');
  assert.ok(g.box.height <= g.name.height + 0.5, `no taller than a text cell: ${JSON.stringify(g)}`);
  const height = await rowHeight();
  const plain = await page.$eval('#libRows tr[data-id] input[data-k="name"]', (i) => i.closest('td').getBoundingClientRect().height);
  assert.ok(height <= plain + 0.5, 'the row keeps its height');

  // the Assigned symbol of the cell's code, in its rare variant; an empty (dashed) slot without one; disabled when empty
  assert.match(await slotImg(slot('Alpha')), /zest-z/);
  assert.match(await slot('Alpha').getAttribute('aria-label'), /^Set symbol: /);
  assert.equal(await slotImg(slot('Beta')), null);
  assert.ok(await slot('Beta').evaluate((b) => b.classList.contains('empty')));
  assert.equal(await slot('Beta').getAttribute('aria-label'), 'Set symbol: none');
  assert.ok(await slot('Gamma').isDisabled());
  assert.match(await slot('Gamma').getAttribute('title'), /Set code first/);

  // it follows the code while typing, and nothing in the row moves
  const layout = () => row('Gamma').evaluate((tr) => { const t = tr.getBoundingClientRect(); return [...tr.querySelectorAll('td:not(.c-check, .c-open) :is(input, select, button)')].map((el) => { const r = el.getBoundingClientRect(); return [r.left - t.left, r.top - t.top, r.width]; }); });
  const before = await layout();
  await code('Gamma').fill('aaa');
  assert.ok(await slot('Gamma').isEnabled());
  assert.match(await slotImg(slot('Gamma')), /zest-z/);
  assert.deepEqual(await layout(), before, 'nothing in the row moves when the slot fills');
  await page.keyboard.press('Escape'); // closes the suggestions
  await page.keyboard.press('Escape'); // undoes the typing
  assert.equal(await code('Gamma').inputValue(), '');
  assert.ok(await slot('Gamma').isDisabled());

  // a click opens the picker for that Set and doesn't edit the card; choosing fills the slot of every row of the Set
  await slot('Beta').click();
  await page.waitForSelector('#symDlg[open]');
  assert.equal(await page.textContent('#symTitle'), 'Symbol for set BBB');
  await page.click('#symGrid .sym-opt[data-id="zesty/wedge"]');
  for (const n of ['Beta', 'Delta']) await page.waitForFunction((el) => /wedge/.test(el.querySelector('img').getAttribute('src') || ''), await slot(n).elementHandle());
  assert.ok(await page.$eval('#library', (d) => d.open), 'the Card library stays open');
  assert.equal(await row('Beta').locator('.row-state').textContent(), '', 'the card was not saved');

  // a typed, unsaved code: the slot is for that code, and the click doesn't save it
  await code('Alpha').fill('CCC');
  await slot('Alpha').click();
  await page.waitForSelector('#symDlg[open]');
  assert.equal(await page.textContent('#symTitle'), 'Symbol for set CCC');
  await page.click('#symCancel');
  await page.waitForSelector('#symDlg:not([open])', { state: 'attached' });
  assert.equal(await row('Alpha').locator('.row-state').textContent(), '', 'not saved by the click');
  assert.equal(await code('Alpha').inputValue(), 'CCC', 'the typed code stays');
  // the cell still has the focus: Enter saves the code, as usual
  assert.ok(await code('Alpha').evaluate((i) => i === document.activeElement), 'the focus is back in the code');
  await page.keyboard.press('Escape'); // closes the suggestions
  await code('Alpha').press('Enter');
  await page.waitForFunction(async (id) => (await (await fetch(`/api/cards/${id}`)).json()).card.footer.set === 'CCC', ids.Alpha);

  assert.deepEqual(errors, []);
});

test('Table Own symbol column: the editor\'s control, its menu, saved at once; locked in a Set with an Assigned symbol', { skip, timeout: 180_000 }, async (t) => {
  const { studio, page, errors, ids, row } = await tableWith(t, [['Alpha', 'AAA'], ['Beta', 'BBB', { setSymbolPreset: 'zesty/wedge' }], ['Gamma', 'CCC']],
    { assignedSymbols: { AAA: 'zesty/zest-z' } });
  const own = (name) => row(name).locator('.c-ownSymbol .own-symbol'), menu = page.locator('#libOwnSymbolMenu');
  const label = async (name) => (await own(name).locator('.own-name').textContent()).trim();
  const menuItems = () => menu.locator('.menu-item').evaluateAll((bs) => bs.filter((b) => !b.hidden).map((b) => [b.querySelector('b').textContent.trim(), b.querySelector('span').textContent.trim(), b.disabled]));
  const openMenu = async (name) => { await own(name).click(); await page.waitForSelector('#libOwnSymbolMenu:popover-open'); };
  const wedge = await page.evaluate(async () => (await (await fetch('/api/set-symbols')).json()).find((d) => d.id === 'zesty/wedge').title);

  // a column between Set and Lang, listed in the Columns menu; the row keeps its height
  const heads = await page.$$eval('#libTable thead th', (ths) => ths.map((th) => th.textContent.trim()));
  assert.equal(heads[heads.indexOf('Set') + 1], 'Own symbol');
  assert.equal(heads[heads.indexOf('Own symbol') + 1], 'Lang');
  const g = await own('Gamma').evaluate((b) => ({ own: b.getBoundingClientRect().height, name: b.closest('tr').querySelector('input[data-k="name"]').getBoundingClientRect().height, cls: b.className }));
  assert.ok(g.own <= g.name + 0.5, `no taller than a text cell: ${JSON.stringify(g)}`);

  // the card's own choice: the thumbnail in the row's rarity, the name cut off with "…", the tooltip
  assert.match(await label('Gamma'), /^Default/);
  assert.equal(await label('Beta'), wedge);
  assert.match(await own('Beta').locator('img').getAttribute('src'), /wedge-common/);
  assert.equal(await own('Beta').locator('.own-name').evaluate((e) => getComputedStyle(e).textOverflow), 'ellipsis');
  assert.ok((await own('Beta').getAttribute('title')).includes(wedge), 'the tooltip names it in full');
  assert.equal(await own('Beta').getAttribute('aria-label'), `Own symbol: ${wedge}`);

  // a new rarity: the thumbnail follows
  await row('Beta').locator('select[data-k="footer.rarity"]').selectOption('M');
  await page.waitForFunction((b) => /wedge-mythic/.test(b.querySelector('img').getAttribute('src')), await own('Beta').elementHandle());

  // the menu: Choose / Upload with "this card" lines; Use default only for a card with its own symbol; Esc closes it only
  await openMenu('Gamma');
  assert.deepEqual((await menuItems()).map(([b, l]) => [b, l]), [['Choose', 'A Set symbol for this card only'], ['Upload', 'An image of your own, for this card only']]);
  await page.keyboard.press('Escape');
  assert.ok(!(await menu.isVisible()));
  assert.ok(await page.$eval('#library', (d) => d.open), 'the Card library stays open');
  await openMenu('Beta');
  const items = await menuItems();
  assert.equal(items[2][0], 'Use default');
  assert.match(items[2][1], /^Show the Default symbol \(now: .+\)$/);
  await page.keyboard.press('Escape');

  // Choose: the picker for this card; the choice is saved at once, like a cell
  await openMenu('Gamma');
  await menu.getByRole('button', { name: /Choose/ }).click();
  await page.waitForSelector('#symDlg[open]');
  await page.click('#symGrid .sym-opt[data-id="zesty/wedge"]');
  await page.waitForFunction(async (id) => (await (await fetch(`/api/cards/${id}`)).json()).card.setSymbolPreset === 'zesty/wedge', ids.Gamma);
  assert.equal(await label('Gamma'), wedge);
  await page.waitForFunction((tr) => tr.querySelector('.row-state').title === 'Saved', await row('Gamma').elementHandle());

  // Use default: back to the Default symbol
  await openMenu('Gamma');
  await menu.getByRole('button', { name: /Use default/ }).click();
  await page.waitForFunction(async (id) => { const { card } = await (await fetch(`/api/cards/${id}`)).json(); return !card.setSymbolPreset && !card.setSymbolId; }, ids.Gamma);
  assert.match(await label('Gamma'), /^Default/);

  // Upload opens the file picker
  await openMenu('Gamma');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menu.getByRole('button', { name: /Upload/ }).click()]);
  assert.ok(chooser);

  // locked in a Set with an Assigned symbol: dimmed with a lock; the menu shows the lock note above greyed-out items
  assert.equal(await own('Alpha').getAttribute('aria-label'), `Own symbol: ${await label('Alpha')}, locked`);
  assert.ok(await own('Alpha').evaluate((b) => b.classList.contains('locked')));
  await openMenu('Alpha');
  assert.match(await menu.locator('.menu-note').textContent(), /^Set AAA's Assigned symbol is shown instead/);
  assert.ok((await menuItems()).every(([, , disabled]) => disabled));
  await page.keyboard.press('Escape');
  // assigning a symbol to a Set locks its rows; removing it unlocks them
  await row('Beta').locator('.c-set .set-slot').click();
  await page.waitForSelector('#symDlg[open]');
  await page.click('#symGrid .sym-opt[data-id="zesty/zest-z"]');
  await page.waitForFunction((b) => b.classList.contains('locked'), await own('Beta').elementHandle());
  await row('Alpha').locator('.c-set .set-slot').click();
  await page.waitForSelector('#symDlg[open]');
  await page.click('#symGrid .sym-opt[data-id=""]');
  await page.waitForFunction((b) => !b.classList.contains('locked'), await own('Alpha').elementHandle());
  // a saved Set code moves the lock along
  await row('Gamma').locator('input[data-k="footer.set"]').fill('BBB');
  await page.keyboard.press('Escape'); // closes the suggestions
  await row('Gamma').locator('input[data-k="footer.set"]').press('Enter');
  await page.waitForFunction((b) => b.classList.contains('locked'), await own('Gamma').elementHandle());
  assert.equal((await savedCard(studio, ids.Gamma)).footer.set, 'BBB');

  // sorting by the column (by its name), and hiding it from the Columns menu
  await page.click('#libTable th[data-sort="ownSymbol"]');
  const names = await page.$$eval('#libRows tr[data-id] input[data-k="name"]', (is) => is.map((i) => i.value));
  assert.equal(names.at(-1), 'Beta', 'the two Default… before Wedge');
  await page.click('#btnLibCols');
  await page.locator('#libColsList input[value="ownSymbol"]').uncheck();
  assert.ok(!(await own('Alpha').isVisible()));

  assert.deepEqual(errors, []);
});

test('Table Own symbol column: choosing a design for a card with collector info off turns it on, as in the editor', { skip, timeout: 180_000 }, async (t) => {
  const { studio, page, errors, ids, row } = await tableWith(t, [['Off', 'ZZZ', { footerOn: false }]]);
  assert.ok(await row('Off').evaluate((tr) => tr.classList.contains('footer-off')));
  await row('Off').locator('.c-ownSymbol .own-symbol').click();
  await page.locator('#libOwnSymbolMenu').getByRole('button', { name: /Choose/ }).click();
  await page.waitForSelector('#symDlg[open]');
  await page.click('#symGrid .sym-opt[data-id="zesty/wedge"]');
  await page.waitForFunction(async (id) => { const { card } = await (await fetch(`/api/cards/${id}`)).json(); return card.setSymbolPreset === 'zesty/wedge' && card.footerOn; }, ids.Off);
  assert.equal((await savedCard(studio, ids.Off)).footer.set, 'ZZZ', 'the Set code stays');
  assert.ok(!(await row('Off').evaluate((tr) => tr.classList.contains('footer-off'))));
  assert.deepEqual(errors, []);
});
