// Draw one card on a Skia canvas, as Card Conjurer composes it: the art, the frames (each masked), the text boxes, the
// set symbol, the collector footer, and the rounded corners cut out. Every decision about where things go comes from
// the shared layout module (src/domain/card-layout.js); the geometry of the frame version from frame-versions.js.
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { TEMPLATES, CARD_SIZE } from '../../domain/templates.js';
import {
  scaleWidth, scaleHeight, dropUndrawableTags, realCardRules, isStamped, pickFrames, withHoloStamp, ptText, footerLines,
  typeWidth, manaCostWidth, nameWidth, nameFit, rulesBox, ptMatters, runsIntoPt, ptAvoidedHeight,
} from '../../domain/card-layout.js';
import { defaultSetSymbol } from '../../engines/setsymbol.js';
import { FRAME_VERSIONS, SKIA_TEMPLATES } from './frame-versions.js';
import { writeText, textState } from './text-engine.js';
import { decode } from './assets.js';

const [W, H] = CARD_SIZE;
const scaleX = scaleWidth, scaleY = scaleHeight; // no card margins
/** Text boxes in the order Card Conjurer draws them, and the layout facts' name for each. */
const TEXT_FACTS = { mana: null, title: 'name', type: 'type', rules: 'rules', pt: 'pt' };
/** Collector lines Card Conjurer never writes (its own trademark and site lines). */
const SKIPPED_FOOTER = ['NOT FOR SALE', 'Wizards of the Coast', 'CardConjurer.com', 'cardconjurer.com'];

/**
 * Draw a card (the Renderer contract's render, src/renderers/index.js). assets: openAssets(). → {canvas, nameFit,
 * ptAvoided, tokenText, textDropped, layoutFacts, prof}.
 */
export function drawCard(assets, card, { artPath = null, template = 'regular', setSymbolPath = null, artPlacement = null } = {}) {
  const tpl = TEMPLATES[template];
  if (!tpl) throw new Error(`unknown template "${template}" (available: ${Object.keys(TEMPLATES).join(', ')})`);
  if (!SKIA_TEMPLATES.includes(template)) throw new Error(`the built-in renderer can't draw the "${template}" template yet (it draws: ${SKIA_TEMPLATES.join(', ')})`);
  const version = FRAME_VERSIONS[tpl.version];
  const prof = {}; let tp = performance.now();
  const lap = (k) => { const n = performance.now(); prof[k] = Math.round(n - tp); tp = n; };

  const { card: cleaned, dropped } = dropUndrawableTags(card);
  const footer = cleaned.footer ? { ...cleaned.footer, rarity: (cleaned.footer.rarity || '').toUpperCase() } : null;
  // the card as frames are picked from it (its own rules text), and as it is drawn (rules text as on real cards)
  const pick = { mana: cleaned.mana, type: cleaned.type, rules: cleaned.rules || '', pt: cleaned.pt, tokenColor: cleaned.tokenColor };
  const c = { ...cleaned, rules: realCardRules(cleaned.rules || '') };
  const stamped = isStamped(c, footer);
  const picked = pickFrames(pick, template, tpl.pack);
  const frames = stamped && picked.length ? withHoloStamp(picked, c, template) : picked;

  // art, auto-fitted to the art window, or placed as given
  const art = artPath ? decode(fs.readFileSync(artPath), `art ${artPath}`) : null;
  const artAt = art && placeArt(art, version.artBounds, artPlacement);
  // set symbol, fitted to its box at the right end of the type line
  let symbol = null;
  if (footer) {
    const buf = setSymbolPath ? fs.readFileSync(setSymbolPath) : Buffer.from(decodeURIComponent(defaultSetSymbol(footer.rarity).split(',')[1]));
    const img = decode(buf, `set symbol ${setSymbolPath || ''}`);
    symbol = { img, ...placeSetSymbol(img, version.setSymbolBounds) };
  }
  lap('art');

  const boxes = Object.fromEntries(Object.entries(version.text).map(([k, b]) => [k, { ...b }]));
  boxes.mana.text = c.mana || '';
  boxes.title.text = c.name || '';
  boxes.type.text = c.type || '';
  boxes.rules.text = c.rules || '';
  boxes.pt.text = ptText(c, template);
  const state = textState({ cardName: (c.name || 'unnamed').replace(/\{[^}]+\}/g, ''), frameNames: frames.map((f) => f.name), manaSymbol: assets.manaSymbol });
  const text = {};
  const record = (key, r) => { if (r.lines.some(Boolean)) text[key] = { lines: r.lines, size: r.size, box: r.box }; };

  // collector footer. Text is laid out now, in Card Conjurer's order, and drawn on the card after the frames
  // (recorded draws, replayed in place of its full-card text layers)
  const footerText = recorder();
  if (footer) {
    for (const [k, box] of Object.entries(footerLines(footer, version.bottomInfoColor))) {
      if (SKIPPED_FOOTER.some((s) => box.text.includes(s))) continue;
      record(`footer.${k}`, writeText(box, footerText, state));
    }
  }
  lap('footer');

  // text box geometry: the type line clear of the set symbol, the name clear of the mana cost, the rules text inset
  const { type, title, mana, rules } = boxes;
  type.width = typeWidth({ x: type.x, width: type.width }, { setSymbolX: symbol ? symbol.x / W : 0, footer });
  const manaPx = manaCostWidth(c.mana, mana, (code) => assets.manaSymbol(code)?.width);
  title.width = nameWidth({ x: title.x, width: title.width }, mana, manaPx);
  const measure = createCanvas(4, 4).getContext('2d');
  measure.font = `${scaleHeight(title.size)}px belerenb`;
  const fit = c.name ? nameFit(title.width * W, measure.measureText(c.name).width) : 1;
  Object.assign(rules, rulesBox({ y: rules.y, height: rules.height }, { stamped, rulesScale: c.rulesScale, rules: c.rules }));
  // the P/T rule: whether a line runs into the P/T box, from the measured lines ({roll} tables are drawn under the
  // frames, so they never do)
  let ptAvoided = false;
  if (ptMatters(c, template, true)) {
    const m = writeText(rules, null, state);
    ptAvoided = !m.toPrePT && runsIntoPt(m.ink, template, rules);
    if (ptAvoided) rules.height = ptAvoidedHeight(template, rules.y);
    lap('ptCheck');
  }

  // the text boxes; {roll} tables go to their own layer, drawn between the frames
  const cardText = recorder(), prePT = recorder();
  state.betweenFrames = false;
  for (const [k, factKey] of Object.entries(TEXT_FACTS)) {
    const r = writeText(boxes[k], cardText, state, { prePT });
    if (factKey) record(factKey, r);
  }
  lap('drawText');

  // compose: art, frames, text, set symbol, footer, then the corners cut out
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  if (art) {
    ctx.save();
    ctx.translate(Math.round(artAt.x), Math.round(artAt.y));
    ctx.drawImage(art, 0, 0, art.width * artAt.zoom, art.height * artAt.zoom);
    ctx.restore();
  }
  lap('drawArt');
  if (state.betweenFrames) {
    // a {roll} table goes between the frames: draw them on the card, the table under the P/T box
    const layer = frames.some((f) => f.erase) ? createCanvas(W, H) : null; // erasing frames must not erase the art
    drawFrames(layer?.getContext('2d') || ctx, frames, assets, prePT);
    if (layer) ctx.drawImage(layer, 0, 0);
  } else ctx.drawImage(frameStack(frames, assets), 0, 0);
  lap('drawFrames');
  cardText.replay(ctx);
  if (symbol) ctx.drawImage(symbol.img, symbol.x, symbol.y, symbol.img.width * symbol.zoom, symbol.img.height * symbol.zoom);
  footerText.replay(ctx);
  cutCorners(ctx, assets.image('/img/frames/cornerCutout.png'));
  lap('drawCard');

  return {
    canvas, prof, nameFit: fit, ptAvoided, tokenText: undefined, textDropped: false,
    layoutFacts: { frames: frames.map((f) => ({ name: f.name, src: f.src, masks: (f.masks || []).map((m) => m.name) })), text, droppedTags: dropped },
  };
}

/**
 * Where the art goes: Card Conjurer's autoFitArt (cover the art window, centered), or the placement given ({x, y} as
 * card fractions, scale: card px per art px). → {x, y, zoom} in card px.
 */
function placeArt(art, b, placement) {
  if (placement) return { x: placement.x * W, y: placement.y * H, zoom: placement.scale };
  if (art.width / art.height > scaleWidth(b.width) / scaleHeight(b.height)) {
    const zoom = Number((scaleHeight(b.height) / art.height * 100).toFixed(1)) / 100;
    return { y: Math.round(scaleY(b.y)), zoom, x: Math.round(scaleX(b.x) - (zoom * art.width - scaleWidth(b.width)) / 2) };
  }
  const zoom = Number((scaleWidth(b.width) / art.width * 100).toFixed(1)) / 100;
  return { x: Math.round(scaleX(b.x)), zoom, y: Math.round(scaleY(b.y) - (zoom * art.height - scaleHeight(b.height)) / 2) };
}

/** Card Conjurer's resetSetSymbol: the symbol fitted inside its box, aligned as the box says. → {x, y, zoom}. */
function placeSetSymbol(img, b) {
  const zoom = Number((img.width / img.height > scaleWidth(b.width) / scaleHeight(b.height)
    ? scaleWidth(b.width) / img.width * 100 : scaleHeight(b.height) / img.height * 100).toFixed(1)) / 100;
  let x = Math.round(scaleX(b.x)), y = Math.round(scaleY(b.y));
  if (b.horizontal === 'center') x = Math.round(scaleX(b.x) - (img.width * zoom) / 2);
  else if (b.horizontal === 'right') x = Math.round(scaleX(b.x) - img.width * zoom);
  if (b.vertical === 'center') y = Math.round(scaleY(b.y) - (img.height * zoom) / 2);
  else if (b.vertical === 'bottom') y = Math.round(scaleY(b.y) - img.height * zoom);
  return { x, y, zoom };
}

/** The frames composed, by the frames: the last few kept (a card being edited is drawn again and again). */
const stacks = new Map();
const STACKS_KEPT = 4;

/** The frames drawn on a layer of their own, from the stacks kept when the same frames were drawn lately. */
function frameStack(frames, assets) {
  const key = JSON.stringify(frames.map((f) => [f.src, f.bounds, f.erase, (f.masks || []).map((m) => m.src)]));
  let stack = stacks.get(key);
  if (stack) { stacks.delete(key); stacks.set(key, stack); return stack; }
  stack = createCanvas(W, H);
  drawFrames(stack.getContext('2d'), frames, assets, null);
  stacks.set(key, stack);
  if (stacks.size > STACKS_KEPT) stacks.delete(stacks.keys().next().value);
  return stack;
}

/**
 * A stand-in drawing context that keeps what the text engine draws (calls, and the drawing state it sets), to replay
 * it on the card later: replay(ctx).
 */
function recorder() {
  const ops = [];
  const replay = (ctx) => { for (const [kind, key, v] of ops) { if (kind === 'set') ctx[key] = v; else ctx[key](...v); } };
  return new Proxy({}, {
    get: (_, k) => (k === 'replay' ? replay : (...a) => { ops.push(['call', k, a]); }),
    set: (_, k, v) => { ops.push(['set', k, v]); return true; },
  });
}

/**
 * The frames in drawing order, each in its bounds and kept only where its masks are; erasing frames cut out what is
 * under them. prePT: the recorded {roll} table, drawn under the first P/T box (or on top when there is none).
 */
function drawFrames(ctx, frames, assets, prePT) {
  let prePTDrawn = !prePT;
  for (const f of frames) {
    const img = assets.image(f.src);
    if (!img) throw new Error(`frame image ${f.src} doesn't exist (Card Conjurer can't draw this card either)`);
    if (!prePTDrawn && f.name.includes('Power/Toughness')) { prePT.replay(ctx); prePTDrawn = true; }
    const b = f.bounds || {};
    const x = Math.round(scaleX(b.x || 0)), y = Math.round(scaleY(b.y || 0));
    const w = Math.round(scaleWidth(b.width || 1)), h = Math.round(scaleHeight(b.height || 1));
    if (!f.masks?.length && !f.erase) { ctx.drawImage(img, x, y, w, h); continue; }
    // the frame on a layer, kept only where every mask is. The layer covers only where the frame and its masks are
    // (the mask regions the card pack lists: most of a mask is transparent), and is drawn only there.
    const regions = [[[x, y, w, h]], ...(f.masks || []).map((m) => assets.maskRegion(m.src)).filter(Boolean)];
    const box = regions.map(bounds).reduce(intersect);
    if (box.w <= 0 || box.h <= 0) continue;
    const layer = createCanvas(box.w, box.h).getContext('2d');
    layer.translate(-box.x, -box.y);
    for (const rects of regions.slice(1)) clipTo(layer, rects);
    layer.drawImage(img, x, y, w, h);
    layer.globalCompositeOperation = 'destination-in';
    for (const m of f.masks || []) {
      const mask = assets.image(m.src);
      if (!mask) throw new Error(`frame mask ${m.src} doesn't exist`);
      layer.drawImage(mask, 0, 0, W, H);
    }
    ctx.globalCompositeOperation = f.erase ? 'destination-out' : 'source-over';
    ctx.drawImage(layer.canvas, box.x, box.y);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (!prePTDrawn) prePT.replay(ctx);
}

/** The bounding box {x, y, w, h} of rectangles [x, y, width, height]. */
function bounds(rects) {
  const x = Math.min(...rects.map((r) => r[0])), y = Math.min(...rects.map((r) => r[1]));
  return { x, y, w: Math.max(...rects.map((r) => r[0] + r[2])) - x, h: Math.max(...rects.map((r) => r[1] + r[3])) - y };
}
const intersect = (a, b) => {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
};

/** Limit drawing to the union of rectangles [x, y, width, height] (within any limit already set). */
function clipTo(ctx, rects) {
  ctx.beginPath();
  for (const [x, y, w, h] of rects) ctx.rect(x, y, w, h);
  ctx.clip();
}

/** The card's rounded corners: Card Conjurer's corner cutout, erased at each corner. */
function cutCorners(ctx, corner) {
  const s = scaleWidth(59 / W);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(corner, 0, 0, s, s);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(corner, 0, -W, s, s);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(corner, -W, -H, s, s);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(corner, -H, 0, s, s);
  ctx.restore();
}
