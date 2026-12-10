// Browser test: the Card library header stays on one row in Table view (1280px and up), with Export/Import CSV in one
// CSV menu. Driven like a user in Chrome. Skips without Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStudio, browserTestSkip, openStudioPage } from './studio-helper.js';

const skip = await browserTestSkip();

/** The visible controls of the Card library header, with their vertical middle, and how many lines the title takes. */
const headerLayout = (page) => page.$eval('#library .lib-head', (head) => {
  const items = [...head.querySelectorAll(':scope > *, :scope > .row > *')]
    .filter((el) => !el.classList.contains('row') && !el.classList.contains('grow') && !el.matches('[popover], input[type=file]'))
    .filter((el) => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getBoundingClientRect().width > 0; })
    .map((el) => { const r = el.getBoundingClientRect(); return { id: el.id || el.tagName, mid: Math.round(r.top + r.height / 2), right: r.right }; });
  const title = document.createRange();
  title.selectNodeContents(head.querySelector('h2'));
  const titleLines = new Set([...title.getClientRects()].map((r) => Math.round(r.top))).size; // one box per line of text
  return { items, titleLines, headRight: head.getBoundingClientRect().right };
});

/** Asserts the header shows `ids` (and no separate Export/Import CSV buttons) all on one row, title on one line, nothing sticking out. */
async function assertOneRow(page, width, ids, what = '') {
  await page.setViewportSize({ width, height: 900 });
  const { items, titleLines, headRight } = await headerLayout(page);
  const shown = items.map((i) => i.id);
  for (const id of ids) assert.ok(shown.includes(id), `${id} is shown at ${width}px${what}`);
  assert.ok(!shown.includes('btnLibExport') && !shown.includes('btnLibImport'), 'no separate Export/Import CSV buttons');
  assert.equal(new Set(items.map((i) => i.mid)).size, 1, `every header control on one row at ${width}px${what}: ${JSON.stringify(items)}`);
  assert.equal(titleLines, 1, `"Card library" on one line at ${width}px${what}`);
  assert.ok(items.every((i) => i.right <= headRight + 0.5), `nothing sticks out of the header at ${width}px${what}`);
}
const TABLE_HEADER = ['libView', 'libSearch', 'libSetBox', 'btnLibCols', 'btnLibCsv', 'btnLibZip', 'btnLibClose'];

test('Card library header: one row in Table view at 1280 and 1440, CSV menu', { skip, timeout: 180_000 }, async (t) => {
  const studio = await startStudio();
  t.after(studio.stop);
  const card = { name: 'One', mana: '{1}', type: 'Instant', oracle: '', template: 'regular', footerOn: true, footer: { rarity: 'C', set: 'AAA' } };
  assert.equal((await studio.json('/api/cards', { method: 'POST', body: { card } })).status, 200);

  const { page, errors, close } = await openStudioPage(studio, { viewport: { width: 1280, height: 900 } });
  t.after(close);
  await page.waitForSelector('#library[open] #libView');
  await page.click('#libView [data-value=table]');
  await page.waitForSelector('#libTable', { state: 'visible' });

  for (const width of [1280, 1440]) await assertOneRow(page, width, TABLE_HEADER);

  // a Set picked: the Set symbol slot in the Set box works, the header still fits on one row, and nothing in it moves
  const places = () => page.$$eval('#library .lib-head > *', (els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  await page.setViewportSize({ width: 1280, height: 900 });
  const before = await places();
  await page.click('#libSet button');
  await page.click('#libSet [role=option]:has-text("AAA")');
  assert.equal(await page.$eval('#libSet', (el) => el.value), 'AAA');
  assert.ok(await page.locator('#libSetBox #btnLibSetSymbol').isEnabled());
  await assertOneRow(page, 1280, TABLE_HEADER, ' with a Set picked');
  assert.deepEqual(await places(), before, 'nothing in the header moves between All sets and a Set');

  // the CSV menu: opens with the keyboard, holds both items, Escape closes only the menu
  const menu = page.locator('#libCsvMenu');
  await page.focus('#btnLibCsv');
  await page.keyboard.press('Enter');
  assert.ok(await menu.isVisible());
  const items = await menu.locator('.menu-item b').allTextContents();
  assert.deepEqual(items, ['Export CSV', 'Import CSV']);
  assert.equal(await menu.locator('.menu-item span').count(), 2, 'each item says in a line what it does');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.startsWith('Export CSV')), true, 'Tab reaches the first item');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.startsWith('Import CSV')), true, 'Tab reaches the second item');
  await page.keyboard.press('Escape');
  assert.ok(!(await menu.isVisible()));
  assert.ok(await page.$eval('#library', (d) => d.open), 'the Card library stays open');

  // Export CSV downloads the CSV
  await page.click('#btnLibCsv');
  const [download] = await Promise.all([page.waitForEvent('download'), menu.getByRole('button', { name: /Export CSV/ }).click()]);
  assert.match(download.suggestedFilename(), /\.csv$/);
  assert.ok(!(await menu.isVisible()), 'the menu closes after choosing');

  // Import CSV opens the file picker
  await page.click('#btnLibCsv');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), menu.getByRole('button', { name: /Import CSV/ }).click()]);
  assert.ok(chooser);

  // only in Table view
  await page.click('#libView [data-value=grid]');
  assert.ok(!(await page.locator('#btnLibCsv').isVisible()), 'no CSV menu in Grid view');

  assert.deepEqual(errors, []);
});
