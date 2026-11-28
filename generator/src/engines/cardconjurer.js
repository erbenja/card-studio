// Drives a local Card Conjurer instance in headless Chrome and renders cards to PNG.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultSetSymbol } from './setsymbol.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// Card Conjurer folder: CC_ROOT env, else the compact copy (tools/compact-cardconjurer.js) if built, else the full checkout.
export const CC_ROOT = process.env.CC_ROOT ? path.resolve(process.env.CC_ROOT)
  : [path.resolve(here, '../../../cardconjurer-compact'), path.resolve(here, '../../../cardconjurer')]
    .find((d) => fs.existsSync(path.join(d, 'creator', 'index.html'))) || path.resolve(here, '../../../cardconjurer');
import { TEMPLATES, CARD_SIZE } from '../domain/templates.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('cardconjurer');
export { TEMPLATES, CARD_SIZE }; // re-exported for engines and CLIs

// Rules text set like printed M15 cards. Tuned against Scryfall scans of real cards rendered with the same text:
// identical line breaks, each line's width within ~10 px, line pitch within 1%, first/last line within ~6 px.
// Card Conjurer's defaults start the text ~20 px too high and set it slightly smaller with looser leading
// (text 2.5% narrower), and its paragraph and flavor-divider gaps are a few px too tall.
//   top/bottom: inset of the text area inside Card Conjurer's rules box (card-height fractions)
//   size: maximum text size (Card Conjurer shrinks it to fit); lineSpacing: leading (fraction of the text size)
//   stamp: lowest the text area may reach on rare/mythic cards (holo stamp tab below the box)
//   paraUp / flavorUp: px removed from each paragraph gap / from each side of the flavor divider bar
export const RULES_INSET = { top: 0.009, bottom: 0.008, size: 0.0364, stamp: 0.9055, lineSpacing: -0.024, paraUp: 6, flavorUp: 7 };

// Real cards set reminder text "(…)" and ability words ("Landfall — …") in italics. Same rule as Card Conjurer's
// own Scryfall import; only the rules part (not flavor), and left alone when the text already has {i} tags.
const ITALIC_EXEMPT = new Set(['Boast', 'Cycling', 'Visit', 'Prize', 'I', 'II', 'III', 'IV', 'I, II', 'II, III', 'III, IV', 'I, II, III',
  'II, III, IV', 'I, II, III, IV', '• Khans', '• Dragons', '• Mirran', '• Phyrexian', 'Prototype', 'Companion', 'To solve', 'Solved']);
export function realCardRules(rules) { // rules text as on real cards: italics, paragraph + flavor spacing
  const cut = rules.search(/\{(?:old)?flavor\}/);
  let oracle = cut < 0 ? rules : rules.slice(0, cut), rest = cut < 0 ? '' : rules.slice(cut);
  if (!/\{\/?i\}/.test(oracle)) oracle = oracle.replace(/\((?:.*?)\)|^(?:• )?[A-Z][^"\n(){}—.,:]{0,30}(?= — )/gm, (a) => (ITALIC_EXEMPT.has(a.trim()) ? a : `{i}${a}{/i}`));
  // Card Conjurer's {flavor} leaves a full empty line for the divider bar (2 line heights from rules to flavor);
  // real cards use ~1.86. Move the bar and the flavor up a little (px at full text size; shrunk text is close enough).
  if (oracle.trim() && /^\{flavor\}/.test(rest)) rest = rest.replace(/^\{flavor\}/, `{/indent}{lns}{up${RULES_INSET.flavorUp}}{bar}{lns}{up${RULES_INSET.flavorUp}}{fixtextalign}{i}`);
  if (RULES_INSET.paraUp) oracle = oracle.replace(/\n/g, `\n{up${RULES_INSET.paraUp}}`);
  return oracle + rest;
}

// Headless Chrome rasterizes canvases through SwiftShader (software GL) by default: ~2 s per 2010x2814 card.
// Use the real GPU instead: Metal on macOS (~0.3 s, visually identical; edge anti-aliasing differs slightly),
// Direct3D 11 on Windows (Chrome falls back to software by itself if the GPU can't be used).
// Override with CC_CHROME_ARGS (e.g. CC_CHROME_ARGS=" " for Chrome's defaults).
const GPU_ARGS = { darwin: '--use-angle=metal', win32: '--use-angle=d3d11' };
const chromeArgs = () => (process.env.CC_CHROME_ARGS !== undefined ? process.env.CC_CHROME_ARGS
  : GPU_ARGS[process.platform] ? `${GPU_ARGS[process.platform]} --enable-gpu-rasterization --ignore-gpu-blocklist` : '').split(' ').filter(Boolean);
const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
};

// Static file server for the Card Conjurer folder, shared by all Chrome instances (no Python needed).
async function startServer(ccRoot) {
  const root = path.resolve(ccRoot);
  const server = http.createServer((req, res) => {
    let file;
    try { file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { res.writeHead(400).end(); return; }
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; } // stay inside the folder
    fs.stat(file, (err, st) => {
      if (!err && st.isDirectory()) { file = path.join(file, 'index.html'); st = fs.existsSync(file) ? fs.statSync(file) : null; }
      if (err || !st) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size });
      fs.createReadStream(file).pipe(res);
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); } };
}

/**
 * Open Card Conjurer for rendering. With jobs > 1, N independent headless Chrome instances share one
 * server and render() calls are spread over them (each Chrome has its own renderer main thread).
 * Returns { render(card, opts) -> Promise<PNG Buffer>, close(), jobs }.
 */
export async function openCardConjurer({ ccRoot = CC_ROOT, verbose = false, jobs = 1 } = {}) {
  const server = await startServer(ccRoot);
  let instances;
  try {
    instances = await Promise.all(Array.from({ length: Math.max(1, jobs) }, () => openInstance(server.base, verbose)));
  } catch (e) { server.close(); throw e; }
  const idle = [...instances], waiting = [];
  async function render(c, opts) {
    const inst = idle.pop() || await new Promise((r) => waiting.push(r));
    try { return await inst.render(c, opts); }
    finally { const next = waiting.shift(); if (next) next(inst); else idle.push(inst); }
  }
  async function close() {
    await Promise.all(instances.map((i) => i.close()));
    server.close();
  }
  return { render, close, jobs: instances.length };
}

async function openInstance(base, verbose) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: chromeArgs() });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  page.on('pageerror', (e) => {
    // Card Conjurer re-declares a couple of globals when htmx swaps the creator in; harmless.
    if (verbose || !/has already been declared/.test(e.message)) log.warn('Card Conjurer page error', { message: e.message });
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
  // Fonts load lazily on first use, so document.fonts.ready alone resolves before any card font is loaded;
  // load every @font-face up front (all local files) so the first card renders like the rest.
  const fontInfo = await page.evaluate(async () => {
    const faces = [...document.fonts];
    const res = await Promise.allSettled(faces.map((f) => f.load()));
    return { total: faces.length, failed: res.filter((r) => r.status === 'rejected').length };
  });
  if (verbose) log.info('fonts loaded', { loaded: fontInfo.total - fontInfo.failed, total: fontInfo.total });

  /**
   * Render one card. `c` = {name, mana, type, rules, pt, artist, footer}. `artPath` = local image file or null (blank art).
   * `template` = key of TEMPLATES. Colors and legendary crowns are picked by Card Conjurer's autoFrame.
   * `c.footer` = {rarity, number, set, language, artist, year, note, copyright} (all optional) turns on the
   * collector footer, a set symbol (`setSymbolPath`, or a default one colored by rarity) and, for rare/mythic,
   * the holo stamp. Without `c.footer` the card has none of these.
   * `artPlacement` = {x, y, scale} (art top-left as card fractions, card px per art px) places the art exactly
   * instead of auto-fitting it to the frame's art window.
   * Returns a PNG Buffer (2010x2814).
   */
  async function render(c, { artPath = null, template = 'regular', setSymbolPath = null, artPlacement = null } = {}) {
    const tpl = TEMPLATES[template];
    if (!tpl) throw new Error(`unknown template "${template}" (available: ${Object.keys(TEMPLATES).join(', ')})`);
    let artUrl = '/img/blank.png';
    if (artPath) {
      const id = String(files.size);
      files.set(id, path.resolve(artPath));
      artUrl = `/__file/${id}/${encodeURIComponent(path.basename(artPath))}`;
    }
    const footer = c.footer ? { ...c.footer, rarity: (c.footer.rarity || '').toUpperCase() } : null;
    let symbolUrl = '/img/blank.png';
    if (footer && setSymbolPath) {
      const id = String(files.size);
      files.set(id, path.resolve(setSymbolPath));
      symbolUrl = `/__file/${id}/${encodeURIComponent(path.basename(setSymbolPath))}`;
    } else if (footer) symbolUrl = defaultSetSymbol(footer.rarity);
    const t0 = performance.now();
    c = { ...c, rules: realCardRules(c.rules || '') };
    const rulesInset = RULES_INSET;
    const result = await page.evaluate(async ({ c, artUrl, tpl, footer, symbolUrl, artPlacement, rulesInset }) => {
      const stamped = !!footer && /^[RM]$/.test(footer.rarity); // rare/mythic: holo stamp under the text box
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const prof = {}; let tp = performance.now();
      const lap = (k) => { const n = performance.now(); prof[k] = Math.round(n - tp); tp = n; };
      // switch frame version (art window, text boxes/colors) when the template changes
      if (card.version !== tpl.version) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = `/js/frames/pack${tpl.pack}.js`;
          s.onload = resolve;
          s.onerror = () => reject(new Error('could not load frame pack ' + tpl.pack));
          document.head.appendChild(s);
        });
        autoFramePack = tpl.pack;
        await document.querySelector('#loadFrameVersion').onclick();
      }
      card.text.title.text = c.name || '';
      card.text.mana.text = c.mana || '';
      card.text.type.text = c.type || '';
      card.text.rules.text = c.rules || '';
      card.text.pt.text = c.pt || '';
      document.querySelector('#info-artist').value = c.artist || '';
      // Card Conjurer redraws the whole card whenever any frame/mask/art image finishes loading
      // (image.onload = drawFrames / drawCard). With ~15 images per card that is ~15 full 2010x2814
      // redraws, most of the render time. Silence both while loading, then draw exactly once.
      const realDrawFrames = window.drawFrames, realDrawCard = window.drawCard;
      window.drawFrames = () => {};
      window.drawCard = () => {};
      try {
        artistEdited(c.artist || '');
        // art: load and auto-fit into the frame's art window
        await new Promise((resolve, reject) => {
          art.onload = () => {
            autoFitArt();
            if (artPlacement) {
              document.querySelector('#art-x').value = artPlacement.x * card.width;
              document.querySelector('#art-y').value = artPlacement.y * card.height;
              document.querySelector('#art-zoom').value = artPlacement.scale * (card.width / 2010) * 100;
              artEdited();
            }
            art.onload = artEdited; resolve();
          };
          art.onerror = () => reject(new Error('could not load art ' + artUrl));
          art.src = artUrl;
        });
        lap('art');
        await new Promise((resolve, reject) => {
          setSymbol.onload = () => { resetSetSymbol(); setSymbol.onload = setSymbolEdited; resolve(); };
          setSymbol.onerror = () => reject(new Error('could not load set symbol ' + symbolUrl.slice(0, 80)));
          setSymbol.src = symbolUrl;
        });
        // clear the previous card's frames so the wait below can't pass on them
        card.frames = [];
        document.querySelector('#autoFrame').value = tpl.pack;
        autoFrame();
        // holo stamp (rare/mythic): frame-colored tab under the text box + the oval foil stamp on top
        if (stamped && card.frames.length) {
          const LETTER = { White: 'W', Blue: 'U', Black: 'B', Red: 'R', Green: 'G', Multicolored: 'M', Artifact: 'A', Land: 'L', Colorless: 'C' };
          const pinlines = card.frames.filter((f) => (f.masks || []).some((m) => m.name === 'Pinline'));
          const letter = pinlines.length > 1 ? 'M' : (LETTER[(pinlines[0]?.name || '').split(' ')[0]] || 'C');
          const stamps = [
            { name: 'Holo Stamp Tab', src: `/img/frames/m15/holoStamps/m15HoloStamp${letter}.png`, masks: [], bounds: { x: 0.436, y: 0.9034, width: 0.128, height: 0.0458 } },
            { name: 'Gray Holo Stamp', src: '/img/frames/m15/holoStamps/gray.png', masks: [], bounds: { x: 0.4554, y: 0.9172, width: 0.0894, height: 0.0320 } },
          ];
          for (const f of stamps) { card.frames.push(f); addFrame([], f); } // last = drawn on top
        }
        const t0 = performance.now();
        for (;;) {
          const imgs = card.frames.flatMap((f) => [f.image, ...(f.masks || []).map((m) => m.image)]);
          if (card.frames.length && imgs.every((im) => im && im.complete && im.naturalWidth)) break;
          if (performance.now() - t0 > 15000) {
            const missing = imgs.filter((im) => !im || !im.complete || !im.naturalWidth).map((im) => im && im.src);
            throw new Error(`frame images did not load: ${missing.join(', ') || 'no frames were added'}`);
          }
          await sleep(16);
        }
        lap('frameLoad');
      } finally {
        window.drawFrames = realDrawFrames;
        window.drawCard = realDrawCard;
      }
      // collector footer. Card Conjurer's own trademark/site lines are left out; the year goes on the right.
      document.querySelector('#enableCollectorInfo').checked = !!footer;
      if (footer) {
        const base = { x: 0.0647, width: 0.8707, oneLine: true, color: card.bottomInfoColor || 'white', outlineWidth: 0.003 };
        const brush = `{savex}{fontbelerenbsc}{fontsize${scaleHeight(0.001)}}{upinline${scaleHeight(0.0005)}}\uFFEE{savex2}`;
        const line1 = [footer.rarity, footer.number && `{kerning3}${footer.number}{kerning0}`].filter(Boolean).join(' ') + (footer.note ? `   ${footer.note}` : '');
        const line2 = [footer.set, footer.language].filter(Boolean).join(' \u2022 ') + (footer.artist ? `  ${brush}${footer.artist}` : '');
        const right = [footer.year && `\u00a9 ${footer.year}`, footer.copyright].filter(Boolean).join(' ');
        card.bottomInfo = {
          line1: { ...base, text: line1, y: 0.9377, height: 0.0171, font: 'gothammedium', size: 0.0171 },
          line2: { ...base, text: line2, y: 0.9548, height: 0.0171, font: 'gothammedium', size: 0.0171 },
          right: { ...base, text: right && `{ptshift0,0.0172}${right}`, y: 0.9377, height: 0.0167, font: 'mplantin', size: 0.0162, align: 'right' },
        };
      }
      await bottomInfoEdited(); lap('footer');
      // Text box geometry, set last: autoFrame() / frame loading replace card.text with fresh objects (keeping only
      // the text), so changes made earlier are lost.
      // keep the type line clear of the set symbol (Card Conjurer shrinks one-line text to its width)
      const type = card.text.type;
      type.fullWidth ??= type.width;
      type.width = footer ? Math.min(type.fullWidth, card.setSymbolX - type.x - 0.012) : type.fullWidth;
      // the rules text area is inset from Card Conjurer's box to match real cards (RULES_INSET); on rare/mythic it
      // also ends above the holo stamp tab (top at y 0.9034). Card Conjurer shrinks the text to fit.
      const rules = card.text.rules;
      rules.fullY ??= rules.y;
      rules.fullHeight ??= rules.height;
      rules.y = rules.fullY + rulesInset.top;
      const bottom = rules.fullY + rules.fullHeight - rulesInset.bottom;
      rules.height = (stamped ? Math.min(bottom, rulesInset.stamp) : bottom) - rules.y;
      if (rulesInset.size) rules.size = rulesInset.size;
      rules.lineSpacing = rulesInset.lineSpacing;
      drawFrames(); lap('drawFrames');
      await drawText(); lap('drawText'); // ends with drawCard() (or drawFrames() when text sits between frame layers)
      drawCard(); lap('drawCard');
      const dataUrl = cardCanvas.toDataURL('image/png'); lap('encode'); // includes the deferred canvas raster
      return { dataUrl, prof };
    }, { c, artUrl, tpl, footer, symbolUrl, artPlacement, rulesInset });
    const png = Buffer.from(result.dataUrl.split(',')[1], 'base64');
    png.prof = { ...result.prof, total: Math.round(performance.now() - t0) }; // per-phase ms, for profiling
    return png;
  }

  async function close() {
    await browser.close();
  }
  return { render, close };
}
