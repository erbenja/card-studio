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
  await page.waitForFunction(() => document.querySelector('#editor input[name="footer.language"] + .sub-menu .sub-opt')?.textContent === 'DE'); // fetched again after the save
  assert.deepEqual(await options('language'), ['DE', 'EN']);
  await field('copyright').focus();
  assert.deepEqual(await options('copyright'), ['© Me']);

  assert.deepEqual(errors, []);
});

/** Saved cards with these Set codes and Artists (the earliest first), and the Studio's page with the library open in the Table view. */
async function libraryWith(t, cards) {
  const studio = await startStudio();
  t.after(studio.stop);
  for (const [name, set, artist] of cards) {
    const card = { name, mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'C', set, language: 'en', artist } };
    assert.equal((await studio.json('/api/cards', { method: 'POST', body: { card } })).status, 200);
  }
  await studio.json('/api/settings', { method: 'POST', body: { libView: 'table' } });
  const { page, errors, close } = await openStudioPage(studio);
  t.after(close);
  await page.waitForSelector('#library[open] #libRows tr[data-id]');
  return { studio, page, errors };
}

test('Remembered values: suggested in the bulk Edit dialog, picked and typed', { skip: !chrome && 'needs Google Chrome', timeout: 180_000 }, async (t) => {
  const { page, errors } = await libraryWith(t, [['One', 'abc', 'John Avon'], ['Two', 'XYZ', 'Rebecca Guay']]);
  await page.check('#libTableAll');
  await page.click('#btnLibSelEdit');
  await page.waitForSelector('#bulkDlg[open]');
  const field = (k) => page.locator(`#bulkForm input[name="${k}"]`);
  const menuOf = (k) => page.locator(`#bulkForm input[name="${k}"] + .sub-menu`);
  const options = (k) => menuOf(k).locator('.sub-opt').allTextContents();
  const ticked = (k) => page.locator(`#bulkForm [data-f="${k}"]`).isChecked();

  // focus shows the values, most recently used first; typing filters and shows upper case
  await field('set').focus();
  assert.deepEqual(await options('set'), ['XYZ', 'ABC']);
  await page.keyboard.type('a');
  assert.equal(await field('set').inputValue(), 'A');
  assert.deepEqual(await options('set'), ['ABC']);
  assert.ok(await ticked('set'), 'typing ticks the field');

  // Enter picks the highlighted one and closes the list; the dialog stays open
  await page.keyboard.press('Enter');
  assert.equal(await field('set').inputValue(), 'ABC');
  assert.ok(!(await menuOf('set').isVisible()));
  assert.ok(await page.locator('#bulkDlg').evaluate((d) => d.open));

  // a click picks one and ticks its field; Esc closes the list, not the dialog
  await field('artist').focus();
  assert.deepEqual(await options('artist'), ['Rebecca Guay', 'John Avon']);
  await menuOf('artist').locator('.sub-opt', { hasText: 'John Avon' }).click();
  assert.equal(await field('artist').inputValue(), 'John Avon');
  assert.ok(await ticked('artist'));
  await field('language').focus();
  await page.keyboard.type('de');
  assert.equal(await field('language').inputValue(), 'DE');
  await page.keyboard.press('Escape');
  assert.ok(!(await menuOf('language').isVisible()));
  assert.ok(await page.locator('#bulkDlg').evaluate((d) => d.open));
  await field('copyright').focus();
  assert.equal(await menuOf('copyright').locator('.sub-empty').textContent(), 'No remembered values yet');

  // applied, the new values are suggested in the editor without reloading
  await field('copyright').fill('© Bulk');
  await page.keyboard.press('Tab'); // the list closes with the focus
  await page.click('#bulkApply');
  await page.waitForSelector('#bulkDlg:not([open])', { state: 'attached' });
  await page.waitForSelector('#library[open] #libRows tr[data-id]');
  await page.click('#btnLibClose');
  await page.click('#btnNew');
  const copyright = page.locator('#editor input[name="footer.copyright"]');
  await copyright.fill('');
  await copyright.focus();
  await page.waitForFunction(() => document.querySelector('#editor input[name="footer.copyright"] + .sub-menu .sub-opt')?.textContent === '© Bulk');
  await page.locator('#editor input[name="footer.language"]').fill('');
  await page.locator('#editor input[name="footer.language"]').focus();
  assert.equal((await page.locator('#editor input[name="footer.language"] + .sub-menu .sub-opt').allTextContents())[0], 'DE');

  assert.deepEqual(errors, []);
});

test('Remembered values: suggested in Table cells, and picking one saves the cell', { skip: !chrome && 'needs Google Chrome', timeout: 180_000 }, async (t) => {
  const { studio, page, errors } = await libraryWith(t, [['One', 'abc', 'John Avon'], ['Two', 'XYZ', 'Rebecca Guay']]);
  const ids = Object.fromEntries((await studio.json('/api/cards')).body.map((c) => [c.name, c.id]));
  const cell = (name, k) => page.locator(`#libRows tr[data-id="${ids[name]}"] input[data-k="footer.${k}"]`);
  const menuOf = (name, k) => page.locator(`#libRows tr[data-id="${ids[name]}"] input[data-k="footer.${k}"] + .sub-menu`);
  const options = (name, k) => menuOf(name, k).locator('.sub-opt').allTextContents();
  const saved = async (name) => (await studio.json(`/api/cards/${ids[name]}`)).body.card.footer;
  const savedState = (name) => page.waitForSelector(`#libRows tr[data-id="${ids[name]}"] .row-state.ok`);

  // focus shows the values; typing filters and shows upper case; Enter picks and saves the cell
  await cell('One', 'set').fill('');
  await cell('One', 'set').focus();
  assert.deepEqual(await options('One', 'set'), ['XYZ', 'ABC']);
  await page.keyboard.type('x');
  assert.equal(await cell('One', 'set').inputValue(), 'X');
  await page.keyboard.press('Enter');
  assert.equal(await cell('One', 'set').inputValue(), 'XYZ');
  assert.ok(!(await menuOf('One', 'set').isVisible()));
  await savedState('One');
  assert.equal((await saved('One')).set, 'XYZ');

  // Esc closes the list and keeps the typing; a second Esc undoes the cell, and the library stays open
  await cell('Two', 'language').fill('');
  await cell('Two', 'language').focus();
  await page.keyboard.type('fr');
  assert.equal(await cell('Two', 'language').inputValue(), 'FR');
  await page.keyboard.press('Escape');
  assert.ok(!(await menuOf('Two', 'language').isVisible()));
  assert.equal(await cell('Two', 'language').inputValue(), 'FR');
  await page.keyboard.press('Escape');
  assert.equal(await cell('Two', 'language').inputValue(), 'EN');
  assert.ok(await page.locator('#library').evaluate((d) => d.open));

  // a click picks one and saves the cell; a typed value saved in a cell is suggested in other cells without reloading
  await cell('Two', 'artist').fill('');
  await menuOf('Two', 'artist').locator('.sub-opt', { hasText: 'John Avon' }).click();
  assert.equal(await cell('Two', 'artist').inputValue(), 'John Avon');
  await savedState('Two');
  assert.equal((await saved('Two')).artist, 'John Avon');
  await cell('Two', 'copyright').fill('© Table');
  await page.keyboard.press('Enter');
  await savedState('Two');
  await cell('One', 'copyright').focus();
  await page.waitForFunction((id) => document.querySelector(`#libRows tr[data-id="${id}"] input[data-k="footer.copyright"] + .sub-menu .sub-opt`)?.textContent === '© Table', ids.One);

  // the list is placed under its cell
  const [box, menu] = await Promise.all([cell('One', 'copyright').boundingBox(), menuOf('One', 'copyright').boundingBox()]);
  assert.ok(Math.abs(menu.y - (box.y + box.height + 4)) < 2 && Math.abs(menu.x - box.x) < 2, `list under its cell: ${JSON.stringify({ box, menu })}`);

  assert.deepEqual(errors, []);
});
