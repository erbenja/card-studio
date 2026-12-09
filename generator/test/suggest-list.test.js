// Browser test: the Studio's own suggestion list (ui/suggest-list.js), on the subtype field of the editor. Driven like
// a user in Chrome. Skips without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, hasChrome, openStudioPage } from './studio-helper.js';

const chrome = await hasChrome();

test('Subtype suggestions: filter, keyboard, click, Esc, messages and placement', { skip: !chrome && 'needs Google Chrome', timeout: 180_000 }, async (t) => {
  const studio = await startStudio();
  t.after(studio.stop);
  const { page, errors, close } = await openStudioPage(studio);
  t.after(close);
  await page.waitForSelector('#library[open]');
  await page.click('#btnLibClose');
  await page.click('#btnNew');

  /** Set the type line as text, then go back to the chips. */
  const typeLine = async (text) => {
    await page.click('#btnTypeText');
    await page.fill('#typeText', text);
    await page.click('#btnTypeText');
  };
  const input = page.locator('#typeSubInput'), menu = page.locator('#typeSubMenu');
  const options = () => page.$$eval('#typeSubMenu .sub-opt', (os) => os.map((o) => o.textContent));
  const active = () => page.$eval('#typeSubMenu', (m) => m.querySelector('.sub-opt.active')?.textContent ?? null);
  const typed = () => page.$eval('#typeText', (el) => el.value);

  await typeLine('Artifact');
  // focus opens the list: the subtypes of the chosen card type, nothing highlighted
  await input.focus();
  assert.ok(await menu.isVisible());
  assert.equal(await input.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(await options(), ['Equipment', 'Vehicle', 'Food', 'Treasure', 'Clue', 'Blood', 'Gold', 'Map']);
  assert.equal(await active(), null);

  // typing filters, matches at the start first, and the first one is ready for Enter
  await page.keyboard.type('e');
  assert.deepEqual(await options(), ['Equipment', 'Vehicle', 'Treasure', 'Clue']);
  assert.equal(await active(), 'Equipment');

  // arrows move the highlight (wrapping), Enter adds it and empties the field
  await page.keyboard.press('ArrowDown');
  assert.equal(await active(), 'Vehicle');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  assert.equal(await active(), 'Clue');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await typed(), 'Artifact — Vehicle');
  assert.equal(await input.inputValue(), '');
  assert.ok(await menu.isVisible(), 'the list stays open for the next subtype');
  assert.ok(!(await options()).includes('Vehicle'), 'a subtype on the card is not suggested again');

  // a click adds one; the focus stays in the field
  await menu.locator('.sub-opt', { hasText: 'Food' }).click();
  assert.equal(await typed(), 'Artifact — Vehicle Food');
  assert.ok(await input.evaluate((el) => el === document.activeElement));

  // Esc closes only the list; an arrow key opens it again
  await page.keyboard.press('Escape');
  assert.ok(!(await menu.isVisible()));
  assert.equal(await input.getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('ArrowDown');
  assert.ok(await menu.isVisible());

  // no match: Enter adds what was typed
  await page.keyboard.type('zzz');
  assert.equal(await menu.locator('.sub-empty').textContent(), 'Enter adds “zzz”');
  await input.fill('');

  // placed under the whole field, as wide as it, and it follows the field when the page scrolls
  const placed = () => page.evaluate(() => {
    const f = document.querySelector('#typeSubs').getBoundingClientRect(), m = document.querySelector('#typeSubMenu').getBoundingClientRect();
    return { dx: Math.round(m.left - f.left), dy: Math.round(m.top - f.bottom), dw: Math.round(m.width - f.width) };
  });
  assert.deepEqual(await placed(), { dx: 0, dy: 4, dw: 0 });
  await page.evaluate(() => {
    let el = document.querySelector('#typeSubs').parentElement;
    while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement;
    (el || document.scrollingElement).scrollTop += 40;
  });
  await page.waitForFunction(() => { // the list moves on the scroll event
    const f = document.querySelector('#typeSubs').getBoundingClientRect(), m = document.querySelector('#typeSubMenu').getBoundingClientRect();
    return Math.round(m.top - f.bottom) === 4;
  }, null, { timeout: 2000 });
  assert.deepEqual(await placed(), { dx: 0, dy: 4, dw: 0 });

  // a card type without subtypes: an empty list says so
  await input.blur();
  await typeLine('Kindred');
  await input.focus();
  assert.equal(await menu.locator('.sub-empty').textContent(), 'No suggestions');

  assert.deepEqual(errors, []);
});
