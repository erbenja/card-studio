// Drives a local Card Conjurer instance in headless Chrome and renders cards to PNG.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CC_ROOT = path.resolve(here, '../../cardconjurer');
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif' };

export async function openCardConjurer({ ccRoot = CC_ROOT, verbose = false } = {}) {
  const port = 8000 + Math.floor(Math.random() * 1000);
  const base = `http://127.0.0.1:${port}`;
  const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ccRoot, stdio: 'ignore' });
  const killServer = () => { try { server.kill(); } catch {} };
  process.on('exit', killServer);

  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/index.html`)).ok) break; } catch {}
    if (i > 50) { killServer(); throw new Error('Card Conjurer server did not start'); }
    await new Promise((r) => setTimeout(r, 200));
  }

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  page.on('pageerror', (e) => {
    // Card Conjurer re-declares a couple of globals when htmx swaps the creator in; harmless.
    if (verbose || !/has already been declared/.test(e.message)) console.warn('[page error]', e.message);
  });

  // Local files (art) are exposed to the page under /__file/<id>/<name>; external requests are blocked.
  const files = new Map();
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(`${base}/__file/`)) {
      const id = url.slice(`${base}/__file/`.length).split('/')[0];
      const file = files.get(id);
      if (!file) return route.fulfill({ status: 404 });
      return route.fulfill({ status: 200, contentType: MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', body: fs.readFileSync(file) });
    }
    return url.startsWith(base) ? route.continue() : route.abort();
  });

  // The creator is an htmx fragment loaded into the root page.
  await page.goto(`${base}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.htmx && window.bindInputs);
  await page.evaluate(() => htmx.trigger(document.body, 'doCreate'));
  await page.waitForFunction(() => window.card && card.text && card.text.title && card.version === 'm15Regular', null, { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);

  /**
   * Render one card. `c` = {name, mana, type, rules, pt, artist}. `artPath` = local image file or null (blank art).
   * Returns a PNG Buffer (2010x2814).
   */
  async function render(c, { artPath = null, frame = 'M15Regular-1' } = {}) {
    let artUrl = '/img/blank.png';
    if (artPath) {
      const id = String(files.size);
      files.set(id, path.resolve(artPath));
      artUrl = `/__file/${id}/${encodeURIComponent(path.basename(artPath))}`;
    }
    const dataUrl = await page.evaluate(async ({ c, artUrl, frame }) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      card.text.title.text = c.name || '';
      card.text.mana.text = c.mana || '';
      card.text.type.text = c.type || '';
      card.text.rules.text = c.rules || '';
      card.text.pt.text = c.pt || '';
      document.querySelector('#info-artist').value = c.artist || '';
      artistEdited(c.artist || '');
      // art: load and auto-fit into the frame's art window
      await new Promise((resolve, reject) => {
        art.onload = () => { autoFitArt(); art.onload = artEdited; resolve(); };
        art.onerror = () => reject(new Error('could not load art ' + artUrl));
        art.src = artUrl;
      });
      document.querySelector('#autoFrame').value = frame;
      autoFrame();
      await sleep(300);
      for (let t = 0; t < 100; t++) {
        const imgs = card.frames.flatMap((f) => [f.image, ...(f.masks || []).map((m) => m.image)]).filter(Boolean);
        if (card.frames.length && imgs.every((im) => im.complete && im.naturalWidth)) break;
        await sleep(100);
      }
      drawFrames();
      await document.fonts.ready;
      await drawText();
      await sleep(300);
      drawCard();
      return cardCanvas.toDataURL('image/png');
    }, { c, artUrl, frame });
    return Buffer.from(dataUrl.split(',')[1], 'base64');
  }

  async function close() {
    await browser.close();
    killServer();
  }
  return { render, close };
}
