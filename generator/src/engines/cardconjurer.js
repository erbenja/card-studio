// Drives a local Card Conjurer instance in a browser page and renders cards to PNG. The page comes from a driver:
// browsers/playwright.js (installed Chrome, the default) or browsers/electron.js (desktop app).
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
import { TEMPLATES, CARD_SIZE, TOKEN_FRAMES } from '../domain/templates.js';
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
// Room between the end of the name and the first mana symbol (fraction of the card width, about a third of a symbol).
export const TITLE_GAP = 0.012;
export const RULES_INSET = { top: 0.009, bottom: 0.008, size: 0.0364, stamp: 0.9055, lineSpacing: -0.024, paraUp: 6, flavorUp: 7 };

// Real cards set reminder text "(…)" and ability words ("Landfall — …") in italics. Same rule as Card Conjurer's
// own Scryfall import; only the rules part (not flavor), and left alone when the text already has {i} tags.
const ITALIC_EXEMPT = new Set(['Boast', 'Cycling', 'Visit', 'Prize', 'I', 'II', 'III', 'IV', 'I, II', 'II, III', 'III, IV', 'I, II, III',
  'II, III, IV', 'I, II, III, IV', '• Khans', '• Dragons', '• Mirran', '• Phyrexian', 'Prototype', 'Companion', 'To solve', 'Solved']);
export function realCardRules(rules) { // rules text as on real cards: italics, paragraph + flavor spacing
  rules = rules.replace(/\{q\}/gi, '{untap}'); // Oracle text writes the untap symbol {Q}; Card Conjurer calls it {untap}
  const cut = rules.search(/\{(?:old)?flavor\}/);
  let oracle = cut < 0 ? rules : rules.slice(0, cut), rest = cut < 0 ? '' : rules.slice(cut);
  if (!/\{\/?i\}/.test(oracle)) oracle = oracle.replace(/\((?:.*?)\)|^(?:• )?[A-Z][^"\n(){}—.,:]{0,30}(?= — )/gm, (a) => (ITALIC_EXEMPT.has(a.trim()) ? a : `{i}${a}{/i}`));
  // Card Conjurer's {flavor} leaves a full empty line for the divider bar (2 line heights from rules to flavor);
  // real cards use ~1.86. Move the bar and the flavor up a little (px at full text size; shrunk text is close enough).
  if (oracle.trim() && /^\{flavor\}/.test(rest)) rest = rest.replace(/^\{flavor\}/, `{/indent}{lns}{up${RULES_INSET.flavorUp}}{bar}{lns}{up${RULES_INSET.flavorUp}}{fixtextalign}{i}`);
  if (RULES_INSET.paraUp) oracle = oracle.replace(/\n/g, `\n{up${RULES_INSET.paraUp}}`);
  return oracle + rest;
}

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
};

// Static file server for the Card Conjurer folder, shared by all pages (no Python needed). Local files the cards use
// (art, set symbols) are exposed under /__file/<id>/<name>; only files registered in `files` can be reached that way.
async function startServer(ccRoot, files) {
  const root = path.resolve(ccRoot);
  const server = http.createServer((req, res) => {
    let file;
    try { file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { res.writeHead(400).end(); return; }
    if (req.url.startsWith('/__file/')) file = files.get(req.url.slice('/__file/'.length).split('/')[0]) || path.join(root, '__file-not-registered__');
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
 * server and render() calls are spread over them. `driver`: a page driver (default: Playwright + installed Chrome).
 * Returns { render(card, opts) -> Promise<PNG Buffer>, close(), jobs }.
 */
export async function openCardConjurer({ ccRoot = CC_ROOT, verbose = false, jobs = 1, driver = null } = {}) {
  driver ??= (await import('./browsers/playwright.js')).playwrightDriver; // loaded lazily: the desktop app ships without Playwright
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
    // frameRules: the rules text Card Conjurer picks frames from, without the flavor text. Its autoFrame cuts at
    // {flavor} itself, but realCardRules rewrites that tag, so a "Mountain" in a land's flavor text would add red.
    c = { ...c, rules: realCardRules(c.rules || ''), frameRules: (c.rules || '').split(/\{(?:old)?flavor\}/)[0] };
    const rulesInset = RULES_INSET;
    // token templates: frames by token color (W U B R G M A L), picked from the pack's own list in the page
    let token = null;
    if (tpl.token) {
      const color = TOKEN_FRAMES[c.tokenColor] ? c.tokenColor : 'A';
      token = { names: TOKEN_FRAMES[color], stampLetter: color === 'L' ? 'C' : color, text: c.tokenText || '' };
    }
    const result = await page.evaluate(async ({ c, artUrl, tpl, footer, symbolUrl, artPlacement, rulesInset, TITLE_GAP, token }) => {
      const stamped = !!footer && /^[RM]$/.test(footer.rarity) && c.holoStamp !== 'none'; // rare/mythic: holo stamp under the text box, unless turned off
      // the cost Card Conjurer picks frames from: Phyrexian marks removed (see autoFrame below)
      const framePickCost = (mana) => (mana || '').replace(/\{([^}]*)\}/g, (sym, inner) => `{${inner.split('/').filter((p) => p.toUpperCase() !== 'P').join('/')}}`);
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const prof = {}; let tp = performance.now();
      const lap = (k) => { const n = performance.now(); prof[k] = Math.round(n - tp); tp = n; };
      // full-art tokens: the pack with the smallest rules box the text fits (or the one chosen), estimated from the text
      // width at its size: lines per paragraph plus a little for each paragraph gap, against what each box holds
      let spec = tpl;
      if (tpl.sizes) {
        spec = tpl.sizes.find((x) => x.key === token.text);
        if (!spec) {
          const size = scaleHeight(rulesInset.size * (c.rulesScale || 1)), width = 0.828 * card.width - 20;
          const m = document.createElement('canvas').getContext('2d');
          m.font = `${size}px mplantin`;
          const paras = (c.rules || '').replace(/\{(?:old)?flavor\}/g, '\n').replace(/\{[^}]*\}/g, (x) => (/^\{[0-9wubrgcxtsqp/]+\}$/i.test(x) ? 'MM' : '')).split('\n').filter((p) => p.trim());
          const lines = paras.reduce((n, p) => n + Math.max(1, Math.ceil(m.measureText(p).width / width)), 0) + Math.max(0, paras.length - 1) * 0.35;
          spec = paras.length ? tpl.sizes.find((x) => x.rulesHeight && lines * size * 1.02 <= x.rulesHeight * card.height - 0.02 * card.height) || tpl.sizes.at(-1) : tpl.sizes[0];
        }
      }
      // Card Conjurer redraws the whole card whenever any frame/mask/art image finishes loading
      // (image.onload = drawFrames / drawCard). With ~15 images per card that is ~15 full 2010x2814
      // redraws, most of the render time. Silence both while loading (and while switching frame packs, which loads
      // and draws too), then draw exactly once.
      // bottomInfoEdited too: addFrame() calls it for every frame added (and artistEdited once), unawaited, and each
      // call ends in a full drawCard() that would run after drawing is restored: ~10 extra redraws, about 1 s per
      // card when Chromium draws canvases on the CPU (no GPU). The footer is written once, below.
      // the originals, kept once per page: a render that fails midway must not leave a silenced one to the next
      window.__real ??= { drawFrames: window.drawFrames, drawCard: window.drawCard, bottomInfoEdited: window.bottomInfoEdited };
      const { drawFrames: realDrawFrames, drawCard: realDrawCard, bottomInfoEdited: realBottomInfoEdited } = window.__real;
      window.drawFrames = () => {};
      window.drawCard = () => {};
      window.bottomInfoEdited = async () => {};
      let textless = false; // token frames without a rules box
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
        // Card Conjurer switches to its snow frame textures when "snow" appears anywhere in the type line (also in
        // a subtype like "Snowman"); those frames aren't in the bundled Card Conjurer, so frames are picked from the
        // type line without it and the card keeps its real text.
        if (token) { // Card Conjurer has no autoFrame for tokens: the token frame of the card's color, plus its P/T box
          // the pack's own frames by name; Card Conjurer draws card.frames[0] on top, so the P/T box goes before the frame
          const byName = (...names) => names.map((n) => availableFrames.find((f) => f.name === n)).find(Boolean);
          const frame = byName(`${token.names.frame} Frame`, 'Artifact Frame', 'Colorless Frame');
          const pt = c.pt && byName(`${token.names.pt} Power/Toughness`, 'Colorless Power/Toughness', 'Artifact Power/Toughness');
          for (const f of [pt, frame].filter(Boolean)) {
            const copy = { name: f.name, src: f.src, masks: [], ...(f.bounds ? { bounds: { ...f.bounds } } : {}) };
            card.frames.push(copy); addFrame([], copy);
          }
        } else {
          // Card Conjurer also treats any "/" in the cost as hybrid (neutral silver bars, split frame), but Phyrexian
          // mana is written with one too: {G}{W/P} is an ordinary green-white gold card on printed cards. Frames are
          // picked with the Phyrexian marks removed ({W/P} → {W}, hybrid Phyrexian {G/W/P} → {G/W}, still hybrid);
          // the card keeps its real cost.
          card.text.type.text = (c.type || '').replace(/snow/gi, '');
          card.text.mana.text = framePickCost(c.mana);
          if (!textless) card.text.rules.text = c.frameRules;
          autoFrame();
          card.text.type.text = c.type || '';
          card.text.mana.text = c.mana || '';
          if (!textless) card.text.rules.text = c.rules || '';
        }
        // holo stamp (rare/mythic): frame-colored tab under the text box + the oval foil stamp on top
        if (stamped && card.frames.length) {
          const LETTER = { White: 'W', Blue: 'U', Black: 'B', Red: 'R', Green: 'G', Multicolored: 'M', Artifact: 'A', Land: 'L', Colorless: 'C' };
          const pinlines = card.frames.filter((f) => (f.masks || []).some((m) => m.name === 'Pinline'));
          const letterOf = (f) => LETTER[(f?.name || '').split(' ')[0]] || 'C';
          // the tab is part of the pinline: one color, or on two-color cards (gold or hybrid, whose pinline is split)
          // the left color with the right color over its right half, split like the pinline (Card Conjurer's
          // "Right Half" mask, stretched over the tab, which is centered on the card)
          let tabs;
          if (token) tabs = [token.stampLetter];
          else if (pinlines.length === 2) {
            const right = pinlines.find((f) => f.masks.some((m) => m.name === 'Right Half')) || pinlines[1];
            tabs = [letterOf(pinlines.find((f) => f !== right)), letterOf(right)];
          } else tabs = [pinlines.length > 2 ? 'M' : letterOf(pinlines[0])];
          if (tabs[1] === tabs[0]) tabs.pop();
          const TAB = { x: 0.436, y: 0.9034, width: 0.128, height: 0.0458 };
          const stamps = [
            ...tabs.map((l, i) => ({ name: 'Holo Stamp Tab', src: `/img/frames/m15/holoStamps/m15HoloStamp${l}.png`, bounds: { ...TAB },
              masks: i ? [{ src: '/img/frames/maskRightHalf.png', name: 'Right Half' }] : [] })),
            // the foil oval: blank (outline only) or with Card Conjurer's holo pattern (card.holoStamp); the name stays "Gray Holo Stamp", which Card Conjurer looks for
            { name: 'Gray Holo Stamp', src: `/img/frames/m15/holoStamps/${c.holoStamp === 'design' ? 'stamp' : 'gray'}.png`, masks: [], bounds: { x: 0.4554, y: 0.9172, width: 0.0894, height: 0.0320 } },
          ];
          // regular frames: autoFrame leaves its list so that pushed frames end up on top; the token list is in drawing
          // order (first = top), so the stamps go first there
          for (const f of token ? [...stamps].reverse() : stamps) { if (token) card.frames.unshift(f); else card.frames.push(f); addFrame([], f); }
        }
        const t0 = performance.now();
        for (;;) {
          // Nyx frames (enchantment creatures) that Card Conjurer has no image for, e.g. the neutral bars of a hybrid
          // card (m15FrameLNyx.png): use the same frame without the stars instead of failing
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
      } catch (e) { window.drawCard = realDrawCard; throw e; } finally {
        window.drawFrames = realDrawFrames;
        window.bottomInfoEdited = realBottomInfoEdited;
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
      try { await bottomInfoEdited(); } finally { window.drawCard = realDrawCard; } lap('footer'); // still without its trailing drawCard()
      // Text box geometry, set last: autoFrame() / frame loading replace card.text with fresh objects (keeping only
      // the text), so changes made earlier are lost.
      // keep the type line clear of the set symbol (Card Conjurer shrinks one-line text to its width)
      const type = card.text.type;
      type.fullWidth ??= type.width;
      type.width = footer ? Math.min(type.fullWidth, card.setSymbolX - type.x - 0.012) : type.fullWidth;
      // keep the name clear of the mana cost. Card Conjurer gives the name the whole title bar, under the right-aligned
      // cost; printed cards never move or shrink the cost, the name gets the room left of it (minus a gap) and is
      // shrunk to fit (oneLine). The cost's width follows Card Conjurer's own layout: each symbol is
      // width × size × 0.78 plus spacing (size × 0.04 + manaSpacing) on both sides.
      const title = card.text.title, mana = card.text.mana;
      title.fullWidth ??= title.width;
      const manaSize = scaleHeight(mana.size), manaGap = manaSize * 0.04 + scaleWidth(mana.manaSpacing || 0);
      let manaPx = 0;
      for (const m of (c.mana || '').match(/\{[^}]+\}/g) || []) {
        const code = m.slice(1, -1).toLowerCase().replaceAll('/', '');
        const sym = getManaSymbol(code) || getManaSymbol(code.split('').reverse().join(''));
        if (sym) manaPx += sym.width * manaSize * 0.78 + 2 * manaGap;
      }
      const manaLeft = (mana.x || 0) + mana.width - manaPx / card.width;
      title.width = manaPx ? Math.max(0.15, Math.min(title.fullWidth, manaLeft - TITLE_GAP - title.x)) : title.fullWidth;
      // how much Card Conjurer will shrink the name to fit: its width at full size against the room it has
      const measure = document.createElement('canvas').getContext('2d');
      measure.font = `${scaleHeight(title.size)}px belerenb`;
      const nameFit = c.name ? Math.min(1, (title.width * card.width) / measure.measureText(c.name).width) : 1;
      // the rules text area is inset from Card Conjurer's box to match real cards (RULES_INSET); on rare/mythic it
      // also ends above the holo stamp tab (top at y 0.9034). Card Conjurer shrinks the text to fit.
      const rules = card.text.rules || { text: '' }; // textless token frames have no rules box
      rules.fullY ??= rules.y;
      rules.fullHeight ??= rules.height;
      rules.y = rules.fullY + rulesInset.top;
      const bottom = rules.fullY + rules.fullHeight - rulesInset.bottom;
      rules.height = (stamped ? Math.min(bottom, rulesInset.stamp) : bottom) - rules.y;
      if (rulesInset.size) rules.size = rulesInset.size * (c.rulesScale || 1); // the card's text size (Card Conjurer still shrinks to fit)
      // d20 tables ({roll…} rows): Card Conjurer closes a row's shaded band at the first line end that has extra line
      // spacing, so with the tuned leading only a row's first line would be shaded. Keep its default leading there.
      rules.lineSpacing = /\{roll/.test(c.rules || '') ? 0 : rulesInset.lineSpacing;
      // keep the rules text out of the P/T box, which covers the rules box's bottom-right corner. As on printed cards,
      // text that ends before the box keeps the whole box; when a line would run into it (test-drawn on a scratch
      // canvas), the box ends above the P/T box and Card Conjurer shrinks the text to fit.
      let ptAvoided = false;
      if (c.pt && tpl.ptBox && rules.text && !textless) {
        const scratch = document.createElement('canvas');
        scratch.width = card.width; scratch.height = card.height;
        const sctx = scratch.getContext('2d', { willReadFrequently: true }); // read back below: keep it on the CPU
        await writeText(rules, sctx);
        const x0 = Math.round((tpl.ptBox.x + 0.008) * card.width), y0 = Math.round((tpl.ptBox.y + 0.006) * card.height);
        const x1 = Math.round((rules.x + rules.width) * card.width), y1 = Math.round((rules.y + rules.height) * card.height);
        if (x1 > x0 && y1 > y0) {
          const px = sctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
          for (let i = 3; i < px.length; i += 4) if (px[i] > 40) { ptAvoided = true; break; }
        }
        if (ptAvoided) rules.height = Math.max(0.05, tpl.ptBox.y + 0.004 - rules.y);
        lap('ptCheck');
      }
      // drawFrames() and drawText() each end with a full drawCard(); compose the card once, after both
      window.drawCard = () => {};
      try {
        drawFrames(); lap('drawFrames');
        await drawText(); lap('drawText'); // may call drawFrames() again when text sits between frame layers
      } finally { window.drawCard = realDrawCard; }
      drawCard(); lap('drawCard');
      const dataUrl = cardCanvas.toDataURL('image/png'); lap('encode'); // includes the deferred canvas raster
      return { dataUrl, prof, nameFit, ptAvoided, tokenText: tpl.sizes ? spec.key : undefined, textDropped: textless && !!(c.rules || '').trim() };
    }, { c, artUrl, tpl, footer, symbolUrl, artPlacement, rulesInset, TITLE_GAP, token });
    const png = Buffer.from(result.dataUrl.split(',')[1], 'base64');
    png.prof = { ...result.prof, total: Math.round(performance.now() - t0) }; // per-phase ms, for profiling
    if (png.prof.total > SLOW_RENDER_MS) log.info('slow render (ms per phase)', { ...png.prof, gpu });
    png.nameFit = result.nameFit;
    png.ptAvoided = result.ptAvoided; // the rules text was fitted above the P/T box
    png.tokenText = result.tokenText; // full-art token: the rules box used (none / short / regular / tall)
    png.textDropped = result.textDropped; // a frame without a rules box, but the card has rules text // 1 = the name fits at full size; 0.7 = shrunk to 70% to fit beside the mana cost
    return png;
  }

  return { render, close: () => page.close(), gpu };
}
