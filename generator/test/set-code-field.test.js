// Browser test: the editor's Set code field (one box: the Set's Assigned symbol in a slot on the left, the code on the
// right) and the Own symbol field below it, for this card only. Driven like a user in Chrome. Skips without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, browserTestSkip, openStudioPage } from './studio-helper.js';

const skip = await browserTestSkip();

test('editor Set code field: Assigned symbol slot inside the box, Own symbol below it for this card only', { skip, timeout: 180_000 }, async (t) => {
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

  // the Own symbol field sits right below the Set code, says it is for this card only
  const own = await page.$eval('#fieldSet', (input) => {
    const next = input.closest('.field').nextElementSibling;
    return { id: next.id, label: next.querySelector('.field-label, :scope > span').textContent.replace(/\s+/g, ' ').trim(),
      buttons: [...next.querySelectorAll('#symbolOwn button')].map((b) => b.textContent.trim()) };
  });
  assert.equal(own.id, 'ownSymbolField');
  assert.equal(own.label, 'Own symbol (this card only)');
  assert.deepEqual(own.buttons, ['Choose', 'Upload', 'Use default']);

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

  // a click opens it too; choosing assigns the symbol to the Set: the slot shows it and the Own symbol locks
  await slot.click();
  await page.waitForSelector('#symDlg[open]');
  await page.click('#symGrid .sym-opt[data-id="zesty/zest-z"]');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#btnSetSymbol img')).visibility === 'visible');
  assert.match(await slotImg(), /zest-z/);
  assert.ok(!(await slot.evaluate((b) => b.classList.contains('empty'))));
  assert.ok(await page.$eval('#symbolOwn', (el) => el.classList.contains('off')), 'the Own symbol buttons are locked');
  assert.match(await page.textContent('#symbolLockNote'), /^Set AAA's symbol is shown instead\. Click the symbol beside the Set code to change it\. This card's Own symbol \(.+\) comes back when it's removed\.$/);

  // another code without an assignment: the slot is empty again and the Own symbol unlocks
  await code.fill('BBB');
  assert.equal(await slotImg(), null);
  assert.ok(!(await page.$eval('#symbolOwn', (el) => el.classList.contains('off'))));

  assert.deepEqual(errors, []);
});
