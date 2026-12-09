// Browser test: the editor's Set code, Language, Artist and Copyright fields suggest their Remembered values
// (GLOSSARY.md) through the Studio's own suggestion list. Driven like a user in Chrome. Skips without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, hasChrome, openStudioPage } from './studio-helper.js';

const chrome = await hasChrome();

test('Remembered values: suggested in the editor, picked, typed, and up to date after a save', { skip: !chrome && 'needs Google Chrome', timeout: 180_000 }, async (t) => {
  const studio = await startStudio();
  t.after(studio.stop);
  const card = (name, footer) => ({ name, mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'C', ...footer } });
  for (const [name, set, artist] of [['One', 'abc', 'John Avon'], ['Two', 'XYZ', 'Rebecca Guay'], ['Three', 'BAX', '']]) {
    assert.equal((await studio.json('/api/cards', { method: 'POST', body: { card: card(name, { set, language: 'en', artist }) } })).status, 200);
  }
  const { page, errors, close } = await openStudioPage(studio);
  t.after(close);
  await page.waitForSelector('#library[open]');
  await page.click('#btnLibClose');
  await page.click('#btnNew');

  const field = (k) => page.locator(`#editor input[name="footer.${k}"]`);
  const menuOf = (k) => page.locator(`#editor input[name="footer.${k}"] + .sub-menu`);
  const options = (k) => menuOf(k).locator('.sub-opt').allTextContents();
  const active = (k) => menuOf(k).evaluate((m) => m.querySelector('.sub-opt.active')?.textContent ?? null);
  const draftFooter = () => page.evaluate(() => JSON.parse(localStorage.getItem('card-studio-draft')).card.footer);
  for (const k of ['set', 'language', 'artist', 'copyright']) await field(k).fill('');

  // focus shows the remembered values, most recently used first, nothing highlighted
  await field('set').focus();
  assert.ok(await menuOf('set').isVisible());
  assert.deepEqual(await options('set'), ['BAX', 'XYZ', 'ABC']);
  assert.equal(await active('set'), null);

  // typing filters (matches at the start first) and shows upper case as you type
  await page.keyboard.type('x');
  assert.equal(await field('set').inputValue(), 'X');
  assert.deepEqual(await options('set'), ['XYZ', 'BAX']);
  assert.equal(await active('set'), 'XYZ');

  // arrows and Enter pick one: it fills the field, the card follows like typing it would, and the list closes
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await field('set').inputValue(), 'BAX');
  assert.ok(!(await menuOf('set').isVisible()));
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('card-studio-draft')).card.footer.set === 'BAX');

  // Esc closes the list and keeps what was typed; any new value can be typed
  await field('artist').focus();
  assert.deepEqual(await options('artist'), ['Rebecca Guay', 'John Avon']);
  await page.keyboard.type('Terese');
  assert.equal(await menuOf('artist').locator('.sub-empty').textContent(), 'No remembered values match');
  await page.keyboard.press('Escape');
  assert.ok(!(await menuOf('artist').isVisible()));
  assert.equal(await field('artist').inputValue(), 'Terese');

  // a click picks one
  await field('artist').fill('');
  await menuOf('artist').locator('.sub-opt', { hasText: 'John Avon' }).click();
  assert.equal(await field('artist').inputValue(), 'John Avon');
  assert.ok(await field('artist').evaluate((el) => el === document.activeElement));

  // Language: upper case while typing; Copyright: an empty list says so
  await field('language').focus();
  await page.keyboard.type('de');
  assert.equal(await field('language').inputValue(), 'DE');
  await field('copyright').focus();
  assert.equal(await menuOf('copyright').locator('.sub-empty').textContent(), 'No remembered values yet');
  await page.keyboard.type('© Me');
  await field('copyright').blur();
  assert.deepEqual(await draftFooter().then(({ set, language, artist, copyright }) => ({ set, language, artist, copyright })),
    { set: 'BAX', language: 'DE', artist: 'John Avon', copyright: '© Me' });

  // nothing is remembered before the save; after it, the lists are up to date without reloading
  await field('copyright').focus();
  assert.equal(await menuOf('copyright').locator('.sub-empty').textContent(), 'No remembered values match', '“© Me” is not remembered yet');
  await field('copyright').blur();
  await page.click('#btnSave');
  await page.waitForFunction(() => document.querySelector('#saveState')?.textContent === 'Saved');
  await field('language').fill('');
  await field('language').focus();
  await page.waitForFunction( // the lists are fetched again after the save
() => document.querySelector('#editor input[name="footer.language"] + .sub-menu .sub-opt')?.textContent === 'DE');
  assert.deepEqual(await options('language'), ['DE', 'EN']);
  await field('copyright').focus();
  assert.deepEqual(await options('copyright'), ['© Me']);

  assert.deepEqual(errors, []);
});
