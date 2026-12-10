// Browser test: the editor's Set code field (one box: the Set's Assigned symbol in a slot on the left, the code on the
// right) and the Own symbol beside it: one control whose menu holds Choose / Upload / Use default. Driven like a user in Chrome. Skips without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, browserTestSkip, openStudioPage } from './studio-helper.js';

const skip = await browserTestSkip();

test('editor Set code field: Assigned symbol slot inside the box, Own symbol beside it with a menu', { skip, timeout: 180_000 }, async (t) => {
  const studio = await startStudio();
  t.after(studio.stop);
  const { page, errors, close } = await openStudioPage(studio);
  t.after(close);
  await page.waitForSelector('#library[open]');
  await page.click('#btnLibClose');
  await page.click('#btnNew');

  const slot = page.locator('#btnSetSymbol'), code = page.locator('#fieldSet');
  const slotImg = () => slot.evaluate((b) => { const i = b.querySelector('img'); return getComputedStyle(i).visibility === 'visible' ? i.getAttribute('src') : null; });
  await code.fill('');

  // one box: the slot on the left, the code on the right, both inside it and on one line
  const box = await page.$eval('#fieldSet', (input) => {
    const r = (el) => el.getBoundingClientRect().toJSON();
    const b = input.parentElement, s = b.querySelector('#btnSetSymbol');
    return { box: r(b), slot: r(s), input: r(input), sameBox: s.parentElement === b };
  });
  assert.ok(box.sameBox, 'the slot and the code share one box');
  for (const k of ['slot', 'input']) {
    const e = box[k];
    assert.ok(e.left >= box.box.left - 0.5 && e.right <= box.box.right + 0.5 && e.top >= box.box.top - 0.5 && e.bottom <= box.box.bottom + 0.5, `${k} inside the box: ${JSON.stringify(box)}`);
  }
  assert.ok(box.slot.right <= box.input.left + 0.5, 'the slot is left of the code');
  assert.ok(Math.abs((box.slot.top + box.slot.height / 2) - (box.input.top + box.input.height / 2)) < 1, 'slot and code centered on one line');
  assert.equal(await page.locator('#editor .set-sym-btn').count(), 0, 'no separate Set symbol button');

  // no code: the slot is disabled and empty
  assert.ok(await slot.isDisabled());
  assert.equal(await slotImg(), null);

  // the Own symbol sits beside the Set code, on the same row: same height, centered, at both editor widths
  const own = page.locator('#btnOwnSymbol');
  const row = () => page.evaluate(() => {
    const r = (el) => el.getBoundingClientRect().toJSON();
    const box = document.querySelector('#fieldSet').parentElement, ctl = document.querySelector('#btnOwnSymbol');
    return { box: r(box), own: r(ctl), num: r(document.querySelector('[name="footer.number"]')), artist: r(document.querySelector('[name="footer.artist"]')), lang: r(document.querySelector('[name="footer.language"]')) };
  });
  for (const width of [340, 430]) {
    await page.evaluate((w) => { document.querySelector('.layout').style.gridTemplateColumns = `${w}px 1fr`; }, width);
    assert.equal(Math.round(await page.$eval('#editor', (e) => e.getBoundingClientRect().width)), width);
    const g = await row();
    assert.ok(g.box.right <= g.own.left, `Set code left of the Own symbol at ${width}px: ${JSON.stringify(g)}`);
    assert.ok(Math.abs(g.box.height - g.own.height) < 1, `same height at ${width}px: ${JSON.stringify(g)}`);
    assert.ok(Math.abs((g.box.top + g.box.height / 2) - (g.own.top + g.own.height / 2)) < 1, `centered on one line at ${width}px`);
    assert.ok(Math.abs(g.box.width - g.own.width) < 1, `two equal halves at ${width}px: ${JSON.stringify(g)}`);
    assert.ok(Math.abs(g.box.left - g.num.left) < 1 && Math.abs(g.box.right - g.num.right) < 1, `the Set code on the left column, as wide as Number above it, at ${width}px: ${JSON.stringify(g)}`);
    assert.ok(Math.abs(g.own.left - g.lang.left) < 1 && Math.abs(g.own.right - g.lang.right) < 1, `the Own symbol on the right column, as wide as Language above it, at ${width}px`);
    assert.ok(g.artist.top > g.own.bottom, 'Artist below the row');
    // a name too long for the control is cut off with "…", the tooltip has it in full
    const name = await page.$eval('#symbolName', (e) => ({ text: e.textContent, ellipsis: getComputedStyle(e).textOverflow, cut: e.scrollWidth > e.clientWidth }));
    assert.equal(name.ellipsis, 'ellipsis');
    if (width === 340) assert.ok(name.cut, `"${name.text}" is cut off at 340px`);
    if (name.cut) assert.ok((await own.getAttribute('title')).includes(name.text), 'a cut name is in full in the tooltip');
  }
  await page.evaluate(() => { document.querySelector('.layout').style.gridTemplateColumns = ''; });
  const ownLabel = await page.$eval('#btnOwnSymbol', (b) => b.closest('.field').querySelector('.field-label, :scope > span').textContent.trim());
  assert.equal(ownLabel, 'Own symbol');
  assert.match(await own.getAttribute('title'), /This card's Own symbol: shown when its Set has no Assigned symbol/);
  assert.match(await own.getAttribute('aria-label'), /^Own symbol: Default/);
  assert.ok(!(await page.$eval('#ownLock', (e) => getComputedStyle(e).visibility === 'visible')), 'no lock icon while unlocked');

  // a click opens the menu: Choose and Upload; Use default only once the card has its own symbol
  const menuItems = () => page.$$eval('#ownSymbolMenu .menu-item', (bs) => bs.filter((b) => !b.hidden).map((b) => ({ title: b.querySelector('b').textContent.trim(), line: b.querySelector('span').textContent.trim(), disabled: b.disabled })));
  await own.click();
  await page.waitForSelector('#ownSymbolMenu:popover-open');
  assert.deepEqual((await menuItems()).map((i) => [i.title, i.line]), [['Choose', 'A Set symbol for this card only'], ['Upload', 'An image of your own, for this card only']]);
  assert.ok(await page.$eval('#symbolLockNote', (e) => e.hidden), 'no lock note while unlocked');
  // Choose: the picker for this card; the control shows the choice and the menu offers Use default
  await page.click('#btnSymbolPick');
  await page.waitForSelector('#symDlg[open]');
  assert.equal(await page.textContent('#symTitle'), 'Own symbol of this card');
  assert.ok(!(await page.$eval('#ownSymbolMenu', (m) => m.matches(':popover-open'))), 'the menu closes when an item is picked');
  await page.click('#symGrid .sym-opt[data-id="zesty/wedge"]');
  await page.waitForSelector('#symDlg:not([open])', { state: 'attached' });
  const chosen = (await page.textContent('#symbolName')).trim();
  assert.doesNotMatch(chosen, /^Default/);
  assert.match(await own.getAttribute('aria-label'), new RegExp(`^Own symbol: ${chosen}$`));
  await own.click();
  await page.waitForSelector('#ownSymbolMenu:popover-open');
  const items = await menuItems();
  assert.deepEqual(items.map((i) => i.title), ['Choose', 'Upload', 'Use default']);
  assert.match(items[2].line, /^Show the Default symbol \(now: .+\)$/);
  // Use default: back to the Default symbol, and the item goes away
  await page.click('#btnSymbolReset');
  assert.match(await page.textContent('#symbolName'), /^Default/);
  await own.click();
  await page.waitForSelector('#ownSymbolMenu:popover-open');
  assert.deepEqual((await menuItems()).map((i) => i.title), ['Choose', 'Upload']);
  await page.keyboard.press('Escape');
  // the card keeps an own symbol for the locked checks below
  await own.click();
  await page.click('#btnSymbolPick');
  await page.click('#symGrid .sym-opt[data-id="zesty/wedge"]');
  await page.waitForSelector('#symDlg:not([open])', { state: 'attached' });

  // a code: the slot is enabled, still empty (no Assigned symbol), and Tab goes from it to the code
  await code.fill('AAA');
  assert.ok(await slot.isEnabled());
  assert.equal(await slotImg(), null);
  assert.ok(await slot.evaluate((b) => b.classList.contains('empty')), 'an empty slot is marked (dashed outline)');
  await slot.focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'fieldSet');

  // Enter on the slot opens the picker for the Set; Esc closes it without a change
  await slot.focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('#symDlg[open]');
  assert.equal(await page.textContent('#symTitle'), 'Symbol for set AAA');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#symDlg:not([open])', { state: 'attached' });
  assert.equal(await slotImg(), null);

  const lockedRow = await row();
  // a click opens it too; choosing assigns the symbol to the Set: the slot shows it and the Own symbol locks
  await slot.click();
  await page.waitForSelector('#symDlg[open]');
  await page.click('#symGrid .sym-opt[data-id="zesty/zest-z"]');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#btnSetSymbol img')).visibility === 'visible');
  assert.match(await slotImg(), /zest-z/);
  assert.ok(!(await slot.evaluate((b) => b.classList.contains('empty'))));
  // locked: the control still shows the card's own choice, dimmed, with a lock icon; nothing in the row moves
  assert.equal((await page.textContent('#symbolName')).trim(), chosen, 'the card keeps showing its own choice');
  assert.ok(await page.$eval('#ownLock', (e) => getComputedStyle(e).visibility === 'visible'), 'a lock icon');
  assert.ok(await own.evaluate((b) => Number(getComputedStyle(b).opacity) < 1 || Number(getComputedStyle(b.querySelector('#symbolName')).opacity) < 1), 'dimmed');
  assert.match(await own.getAttribute('title'), /^Locked: set AAA's Assigned symbol is shown instead/);
  assert.match(await own.getAttribute('aria-label'), new RegExp(`^Own symbol: ${chosen}, locked$`));
  assert.deepEqual(await row(), lockedRow, 'nothing in the row moves when the lock turns on');
  // the menu still opens: the lock note on top, the items greyed out
  await own.click();
  await page.waitForSelector('#ownSymbolMenu:popover-open');
  assert.ok(!(await page.$eval('#symbolLockNote', (e) => e.hidden)));
  assert.match(await page.textContent('#symbolLockNote'), /^Set AAA's Assigned symbol is shown instead\. Click the symbol beside the Set code to change it\. This card's Own symbol \(.+\) comes back when it's removed\.$/);
  assert.deepEqual((await menuItems()).map((i) => [i.title, i.disabled]), [['Choose', true], ['Upload', true], ['Use default', true]]);
  await page.keyboard.press('Escape');

  // another code without an assignment: the slot is empty again and the Own symbol unlocks
  await code.fill('BBB');
  assert.equal(await slotImg(), null);
  assert.ok(!(await page.$eval('#ownLock', (e) => getComputedStyle(e).visibility === 'visible')));
  assert.deepEqual(await row(), lockedRow, 'nothing in the row moves when the lock turns off');
  await own.click();
  await page.waitForSelector('#ownSymbolMenu:popover-open');
  assert.ok(await page.$eval('#symbolLockNote', (e) => e.hidden));
  assert.ok((await menuItems()).every((i) => !i.disabled), 'the items work again');
  await page.keyboard.press('Escape');

  assert.deepEqual(errors, []);
});
