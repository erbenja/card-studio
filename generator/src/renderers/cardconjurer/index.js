// The Card Conjurer renderer: drives a local Card Conjurer instance in browser pages and renders cards to PNG. Opened
// through the Renderer seam (src/renderers/index.js), never directly. The pages come from a driver, a private detail
// of this renderer: browsers/electron.js inside the desktop app (Electron's main process), else browsers/playwright.js
// (installed Chrome). Where things go on the card is decided by the shared layout module (src/domain/card-layout.js),
// which the page loads too.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultSetSymbol } from '../../engines/setsymbol.js';
import { TEMPLATES } from '../../domain/templates.js';
import { dropUndrawableTags, realCardRules } from '../../domain/card-layout.js';
import { createLogger } from '../../util/logger.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '../../../..');
// Card Conjurer folder: CC_ROOT env, else the compact copy (tools/compact-cardconjurer.js) if built, else the full checkout.
export const CC_ROOT = process.env.CC_ROOT ? path.resolve(process.env.CC_ROOT)
  : [path.join(REPO, 'cardconjurer-compact'), path.join(REPO, 'cardconjurer')]
    .find((d) => fs.existsSync(path.join(d, 'creator', 'index.html'))) || path.join(REPO, 'cardconjurer');
// The layout module and what it imports, served to the page under /__lib/ (it imports them from there)
const DOMAIN = path.resolve(here, '../../domain');
const LIB = new Map(['card-layout.js', 'templates.js'].map((f) => [f, path.join(DOMAIN, f)]));

const log = createLogger('cardconjurer');
const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
};

// Static file server for the Card Conjurer folder, shared by all pages (no Python needed). Local files the cards use
// (art, set symbols) are exposed under /__file/<id>/<name>; only files registered in `files` can be reached that way.
// The layout module is under /__lib/<name> (LIB).
async function startServer(ccRoot, files) {
  const root = path.resolve(ccRoot);
  const server = http.createServer((req, res) => {
    let file;
    try { file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { res.writeHead(400).end(); return; }
    if (req.url.startsWith('/__file/')) file = files.get(req.url.slice('/__file/'.length).split('/')[0]) || path.join(root, '__file-not-registered__');
    else if (req.url.startsWith('/__lib/')) file = LIB.get(req.url.slice('/__lib/'.length)) || path.join(root, '__lib-not-found__');
    else if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; } // stay inside the folder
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
 * Open Card Conjurer for rendering. With jobs > 1, N independent pages (each with its own renderer process) share one
 * server and render() calls are spread over them. handleSignals: let Playwright close Chrome and exit on Ctrl+C /
 * SIGTERM (CLIs); false for an app that closes its renderer itself. Returns the Renderer contract
 * (src/renderers/index.js): { render(card, opts), close(), jobs }.
 */
export async function openCardConjurer({ ccRoot = CC_ROOT, verbose = false, jobs = 1, handleSignals = true } = {}) {
  const driver = await pageDriver({ handleSignals });
  const files = new Map(); // /__file/<id> → local path
  const server = await startServer(ccRoot, files);
  let instances;
  try {
    instances = await Promise.all(Array.from({ length: Math.max(1, jobs) }, () => openInstance(server.base, files, driver, verbose)));
  } catch (e) { server.close(); throw e; }
  // Which GPU the pages actually got. Software rendering (SwiftShader, WARP) makes each render several times slower;
  // it happens without a usable GPU driver (virtual machines, Remote Desktop, blocklisted or very old drivers).
  const gpu = instances[0].gpu;
  if (SOFTWARE_GPU.test(gpu)) log.warn('card renderer has no GPU: rendering in software, which is several times slower', { gpu });
  else log.info('card renderer GPU', { gpu });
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
  return { render, close, jobs: instances.length, gpu };
}

/**
 * The page driver: Electron's own windows in the desktop app (its main process), else Playwright with the installed
 * Chrome. Loaded lazily: the desktop app ships without Playwright, and Electron exists only there.
 */
async function pageDriver({ handleSignals }) {
  if (process.versions.electron && process.type === 'browser') return (await import('./browsers/electron.js')).electronDriver;
  return (await import('./browsers/playwright.js')).createPlaywrightDriver({ handleSignals });
}

const SOFTWARE_GPU = /SwiftShader|Basic Render|llvmpipe|softpipe|software|unavailable/i;
/** Renders slower than this are logged with their per-phase times (to see where a slow machine spends them). */
const SLOW_RENDER_MS = 700;

async function openInstance(base, files, driver, verbose) {
  // Card Conjurer re-declares a couple of globals when htmx swaps the creator in; harmless.
  const onError = (message) => { if (verbose || !/has already been declared/.test(message)) log.warn('Card Conjurer page error', { message }); };
  // External requests are blocked by the driver; the page only talks to the local server.
  const page = await driver.openPage({ base, viewport: { width: 1600, height: 1200 }, onError });

  // The creator is an htmx fragment loaded into the root page.
  await page.waitFor(() => window.htmx && window.bindInputs);
  await page.evaluate(() => htmx.trigger(document.body, 'doCreate'));
  await page.waitFor(() => window.card && card.text && card.text.title && card.version === 'm15Regular', 30000);
  // Fonts load lazily on first use, so document.fonts.ready alone resolves before any card font is loaded;
  // load every @font-face up front (all local files) so the first card renders like the rest.
  const fontInfo = await page.evaluate(async () => {
    const faces = [...document.fonts];
    const res = await Promise.allSettled(faces.map((f) => f.load()));
    return { total: faces.length, failed: res.filter((r) => r.status === 'rejected').length };
  });
  if (verbose) log.info('fonts loaded', { loaded: fontInfo.total - fontInfo.failed, total: fontInfo.total });
  // the GPU behind the page's canvases, as WebGL reports it ("ANGLE (NVIDIA …, Direct3D11 …)", or "SwiftShader" when
  // Chromium renders in software)
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return 'unavailable (no WebGL)';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }).catch(() => 'unknown');

  /** Render one card: the Renderer contract's render (src/renderers/index.js). */
  async function render(card, { artPath = null, template = 'regular', setSymbolPath = null, artPlacement = null } = {}) {
    const tpl = TEMPLATES[template];
    if (!tpl) throw new Error(`unknown template "${template}" (available: ${Object.keys(TEMPLATES).join(', ')})`);
    const { card: cleaned, dropped } = dropUndrawableTags(card);
    let artUrl = '/img/blank.png';
    if (artPath) {
      const id = String(files.size);
      files.set(id, path.resolve(artPath));
      artUrl = `/__file/${id}/${encodeURIComponent(path.basename(artPath))}`;
    }
    const footer = cleaned.footer ? { ...cleaned.footer, rarity: (cleaned.footer.rarity || '').toUpperCase() } : null;
    let symbolUrl = '/img/blank.png';
    if (footer && setSymbolPath) {
      const id = String(files.size);
      files.set(id, path.resolve(setSymbolPath));
      symbolUrl = `/__file/${id}/${encodeURIComponent(path.basename(setSymbolPath))}`;
    } else if (footer) symbolUrl = defaultSetSymbol(footer.rarity);
    const t0 = performance.now();
    // the card as frames are picked from it (its own rules text), and as it is drawn (rules text as on real cards)
    const pick = { mana: cleaned.mana, type: cleaned.type, rules: cleaned.rules || '', pt: cleaned.pt, tokenColor: cleaned.tokenColor };
    const c = { ...cleaned, rules: realCardRules(cleaned.rules || '') };
    const result = await page.evaluate(async ({ c, pick, template, tpl, footer, symbolUrl, artUrl, artPlacement }) => {
      const L = await import('/__lib/card-layout.js');
      const stamped = L.isStamped(c, footer);
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const prof = {}; let tp = performance.now();
      const lap = (k) => { const n = performance.now(); prof[k] = Math.round(n - tp); tp = n; };
      // full-art tokens: the pack with the rules box the text fits (or the one chosen), measured in the rules font
      let spec = tpl;
      if (tpl.sizes) {
        const m = document.createElement('canvas').getContext('2d');
        spec = L.tokenTextSize(template, { tokenText: c.tokenText || '', rules: c.rules, rulesScale: c.rulesScale }, (text, size) => { m.font = `${size}px mplantin`; return m.measureText(text).width; });
      }
      // Card Conjurer redraws the whole card whenever any frame/mask/art image finishes loading
      // (image.onload = drawFrames / drawCard). With ~15 images per card that is ~15 full 2010x2814
      // redraws, most of the render time. Silence both while loading (and while switching frame packs, which loads
      // and draws too), then draw exactly once.
      // bottomInfoEdited too: addFrame() calls it for every frame added (and artistEdited once), unawaited, and each
      // call ends in a full drawCard() that would run after drawing is restored: ~10 extra redraws, about 1 s per
      // card when Chromium draws canvases on the CPU (no GPU). The footer is written once, below.
      // the originals, kept once per page: a render that fails midway must not leave a silenced one to the next
      window.__real ??= { drawFrames: window.drawFrames, drawCard: window.drawCard, bottomInfoEdited: window.bottomInfoEdited, writeText: window.writeText, getManaSymbol: window.getManaSymbol };
      const { drawFrames: realDrawFrames, drawCard: realDrawCard, bottomInfoEdited: realBottomInfoEdited } = window.__real;
      window.writeText = window.__real.writeText;
      window.getManaSymbol = window.__real.getManaSymbol;
      window.drawFrames = () => {};
      window.drawCard = () => {};
      window.bottomInfoEdited = async () => {};
      let textless = false; // token frames without a rules box
      let frameMismatch = null, frames;
      try {
        // switch frame version (art window, text boxes/colors) when the template changes
        if (card.version !== spec.version) {
          await new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = `/js/frames/pack${spec.pack}.js`;
            s.onload = resolve;
            s.onerror = () => reject(new Error('could not load frame pack ' + spec.pack));
            document.head.appendChild(s);
          });
          autoFramePack = spec.pack;
          await document.querySelector('#loadFrameVersion').onclick();
        }
        textless = !card.text.rules;
        card.text.title.text = c.name || '';
        card.text.mana.text = c.mana || '';
        card.text.type.text = c.type || '';
        if (!textless) card.text.rules.text = c.rules || '';
        card.text.pt.text = c.pt || '';
        document.querySelector('#info-artist').value = c.artist || '';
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
        document.querySelector('#autoFrame').value = spec.pack;
        // the frames the layout module picks (drawing order); Card Conjurer keeps card.frames top first
        let expected = L.pickFrames(pick, template, spec.pack);
        if (stamped && expected.length) expected = L.withHoloStamp(expected, c, template);
        if (tpl.token) { // Card Conjurer has no autoFrame for tokens: the module's frames are drawn
          card.frames = L.pickFrames(pick, template, spec.pack).reverse();
          for (const f of card.frames) addFrame([], f);
        } else {
          // Card Conjurer's autoFrame picks the frames; the module's pick is checked against them below. It is fed what
          // the module picks from (framePick*), and the card keeps its real text.
          card.text.type.text = L.framePickType(c.type);
          card.text.mana.text = L.framePickCost(c.mana);
          if (!textless) card.text.rules.text = L.frameRules(pick.rules);
          autoFrame();
          card.text.type.text = c.type || '';
          card.text.mana.text = c.mana || '';
          if (!textless) card.text.rules.text = c.rules || '';
          card.text.pt.text = L.ptText(c, template);
          await sleep(0); // autoFrame puts its frames in their final order a moment later
        }
        if (stamped && card.frames.length) {
          const drawn = card.frames.slice().reverse();
          const all = L.withHoloStamp(drawn, c, template);
          card.frames = all.slice().reverse();
          for (const f of all) if (!drawn.includes(f)) addFrame([], f);
        }
        const t0 = performance.now();
        for (;;) {
          // Nyx frames (enchantment creatures) that Card Conjurer has no image for, e.g. the neutral bars of a hybrid
          // card (m15FrameLNyx.png): use the same frame without the stars instead of failing (the module's pick does too)
          for (const f of card.frames) {
            const im = f.image;
            if (im && im.complete && !im.naturalWidth && /\/m15\/nyx\/.*Nyx\.png$/.test(f.src || '')) {
              f.src = f.src.replace('/m15/nyx/', '/m15/regular/').replace(/Nyx\.png$/, '.png');
              im.src = f.src;
            }
          }
          const imgs = card.frames.flatMap((f) => [f.image, ...(f.masks || []).map((m) => m.image)]);
          if (card.frames.length && imgs.every((im) => im && im.complete && im.naturalWidth)) break;
          if (performance.now() - t0 > 15000) {
            const missing = imgs.filter((im) => !im || !im.complete || !im.naturalWidth).map((im) => im && im.src);
            throw new Error(`frame images did not load: ${missing.join(', ') || 'no frames were added'}`);
          }
          await sleep(16);
        }
        lap('frameLoad');
        frames = card.frames.slice().reverse();
        const same = (f) => JSON.stringify([f.name, f.src, (f.masks || []).map((m) => [m.name, m.src]), f.bounds ? [f.bounds.x, f.bounds.y, f.bounds.width, f.bounds.height] : null, !!f.erase]);
        if (frames.map(same).join() !== expected.map(same).join()) frameMismatch = { cardConjurer: frames.map((f) => f.name), module: expected.map((f) => f.name) };
      } catch (e) { window.drawCard = realDrawCard; throw e; } finally {
        window.drawFrames = realDrawFrames;
        window.bottomInfoEdited = realBottomInfoEdited;
      }
      // Layout facts of the text: what writeText draws in each box, recorded while it draws. A line ends where the
      // text engine copies its line canvas into the paragraph; each try at a smaller size clears the paragraph.
      const text = {};
      const ligatures = { '': 'f', '': 'h', '': 'm', '': 'n', '': 'k' }; // belerenb word ends
      const P = CanvasRenderingContext2D.prototype;
      const symbolOf = new Map([...mana.values()].map((s) => [s.image, s.name]));
      const recordText = (boxes) => {
        window.writeText = function (box, target) {
          const key = boxes.get(box);
          if (!key) return window.__real.writeText(box, target);
          const lc = window.lineContext, pc = window.paragraphContext, lines = [];
          let line = '', tries = 0, symbol = null;
          lc.fillText = function (s, ...a) { line += s; return P.fillText.call(this, s, ...a); };
          lc.drawImage = function (src, ...a) { // mana symbols (drawn through a canvas of their own), the flavor bar
            if (src instanceof HTMLImageElement) line += `{${symbolOf.get(src) ?? 'image'}}`;
            else if (src !== window.lineCanvas) line += `{${symbol}}`;
            return P.drawImage.call(this, src, ...a);
          };
          pc.clearRect = function (...a) { tries++; lines.length = 0; line = ''; return P.clearRect.apply(this, a); };
          pc.drawImage = function (src, ...a) { if (src === window.lineCanvas) { lines.push(line); line = ''; } return P.drawImage.call(this, src, ...a); };
          window.getManaSymbol = (k) => { const s = window.__real.getManaSymbol(k); if (s && !String(k).startsWith('back')) symbol = s.name; return s; };
          try { return window.__real.writeText(box, target); } finally {
            delete lc.fillText; delete lc.drawImage; delete pc.clearRect; delete pc.drawImage;
            window.getManaSymbol = window.__real.getManaSymbol;
            const drawn = lines.map((l) => l.replace(/[-]/g, (ch) => ligatures[ch]).trimEnd());
            if (drawn.some(Boolean)) {
              text[key] = { lines: drawn, size: (scaleHeight(box.size) || scaleHeight(0.038)) - (tries - 1) + parseInt(box.fontSize || '0'),
                box: { x: scaleX(box.x || 0), y: scaleY(box.y || 0), width: scaleWidth(box.width), height: scaleHeight(box.height) } };
            }
          }
        };
      };
      // collector footer. Card Conjurer's own trademark/site lines are left out; the year goes on the right.
      document.querySelector('#enableCollectorInfo').checked = !!footer;
      if (footer) card.bottomInfo = L.footerLines(footer, card.bottomInfoColor || 'white');
      recordText(new Map(footer ? Object.entries(card.bottomInfo).map(([k, box]) => [box, `footer.${k}`]) : []));
      try { await bottomInfoEdited(); } finally { window.drawCard = realDrawCard; window.writeText = window.__real.writeText; } lap('footer'); // still without its trailing drawCard()
      // Text box geometry, set last: autoFrame() / frame loading replace card.text with fresh objects (keeping only
      // the text), so changes made earlier are lost.
      const type = card.text.type;
      type.fullWidth ??= type.width;
      type.width = L.typeWidth({ x: type.x, width: type.fullWidth }, { setSymbolX: card.setSymbolX, footer });
      const title = card.text.title, manaBox = card.text.mana;
      title.fullWidth ??= title.width;
      const manaPx = L.manaCostWidth(c.mana, manaBox, (code) => getManaSymbol(code)?.width);
      title.width = L.nameWidth({ x: title.x, width: title.fullWidth }, manaBox, manaPx);
      // how much the name will be shrunk to fit: its width at full size against the room it has
      const measure = document.createElement('canvas').getContext('2d');
      measure.font = `${scaleHeight(title.size)}px belerenb`;
      const nameFit = c.name ? L.nameFit(title.width * card.width, measure.measureText(c.name).width) : 1;
      const rules = card.text.rules || { text: '' }; // textless token frames have no rules box
      rules.fullY ??= rules.y;
      rules.fullHeight ??= rules.height;
      Object.assign(rules, L.rulesBox({ y: rules.fullY, height: rules.fullHeight }, { stamped, rulesScale: c.rulesScale, rules: c.rules }));
      // the P/T rule (L.ptZone): whether a line runs into the P/T box, test-drawn on a scratch canvas
      let ptAvoided = false;
      if (L.ptMatters(c, template, !textless)) {
        const scratch = document.createElement('canvas');
        scratch.width = card.width; scratch.height = card.height;
        const sctx = scratch.getContext('2d', { willReadFrequently: true }); // read back below: keep it on the CPU
        await writeText(rules, sctx);
        const { x0, y0 } = L.ptZone(template);
        const x1 = Math.round((rules.x + rules.width) * card.width), y1 = Math.round((rules.y + rules.height) * card.height);
        if (x1 > x0 && y1 > y0) {
          const px = sctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
          for (let i = 3; i < px.length; i += 4) if (px[i] > 40) { ptAvoided = true; break; }
        }
        if (ptAvoided) rules.height = L.ptAvoidedHeight(template, rules.y);
        lap('ptCheck');
      }
      // drawFrames() and drawText() each end with a full drawCard(); compose the card once, after both
      window.drawCard = () => {};
      recordText(new Map([[card.text.title, 'name'], [card.text.type, 'type'], [card.text.rules, 'rules'], [card.text.pt, 'pt']].filter(([box]) => box)));
      try {
        drawFrames(); lap('drawFrames');
        await drawText(); lap('drawText'); // may call drawFrames() again when text sits between frame layers
      } finally { window.drawCard = realDrawCard; window.writeText = window.__real.writeText; }
      drawCard(); lap('drawCard');
      const dataUrl = cardCanvas.toDataURL('image/png'); lap('encode'); // includes the deferred canvas raster
      return {
        dataUrl, prof, nameFit, ptAvoided, tokenText: tpl.sizes ? spec.key : undefined, textDropped: textless && !!(c.rules || '').trim(), frameMismatch,
        frames: frames.map((f) => ({ name: f.name, src: f.src, masks: (f.masks || []).map((m) => m.name) })), text,
      };
    }, { c, pick, template, tpl, footer, symbolUrl, artUrl, artPlacement });
    const png = Buffer.from(result.dataUrl.split(',')[1], 'base64');
    png.prof = { ...result.prof, total: Math.round(performance.now() - t0) }; // per-phase ms, for profiling
    if (png.prof.total > SLOW_RENDER_MS) log.info('slow render (ms per phase)', { ...png.prof, gpu });
    if (result.frameMismatch) log.warn('Card Conjurer picked other frames than the layout module', { card: card.name, template, ...result.frameMismatch });
    png.nameFit = result.nameFit; // 1 = the name fits at full size; 0.7 = shrunk to 70% to fit beside the mana cost
    png.ptAvoided = result.ptAvoided; // the rules text was fitted above the P/T box
    png.tokenText = result.tokenText; // full-art token: the rules box used (none / short / regular / tall)
    png.textDropped = result.textDropped; // a frame without a rules box, but the card has rules text
    png.layoutFacts = { frames: result.frames, text: result.text, droppedTags: dropped };
    return png;
  }

  return { render, close: () => page.close(), gpu };
}
