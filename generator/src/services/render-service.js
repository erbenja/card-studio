// Studio card → PNG with Card Conjurer: text from the card record, art placed by ArtPlacementService.
import { toRenderText } from '../domain/card.js';
import { templateOr } from '../domain/templates.js';
import { cardSymbol, symbolKey } from '../domain/card-symbol.js';
import fs from 'node:fs';
import sharp from 'sharp';
import { adjustPlacement, adjustmentFor } from '../engines/art-window.js';

export class RenderService {
  /** @param {{engine: {render(c, opts)}, placement: import('./art-placement-service.js').ArtPlacementService, uploads: import('./upload-service.js').UploadService}} deps */
  constructor({ engine, placement, uploads, symbols = null, settings = null }) {
    Object.assign(this, { engine, placement, uploads, symbols, settings });
    this.active = 0; this.lastActive = 0; // renders the user is waiting for, and when the last one ended
  }

  /**
   * background: a render nobody is waiting for (re-rendering old cards). It starts only when no other render has run
   * for a moment, so the user's own renders (preview, save, import) never queue behind it; being one at a time,
   * it leaves the other renderer pages free.
   * @returns {{png: Buffer, notes: string[], ms: number}}
   */
  async render(card, { background = false, until = null } = {}) {
    if (background) { // until() → true: stop waiting (something more urgent is queued behind this render)
      while ((this.active > 0 || performance.now() - this.lastActive < BACKGROUND_QUIET_MS) && !until?.()) await new Promise((r) => setTimeout(r, 250));
      return this.renderNow(card);
    }
    this.active++;
    try { return await this.renderNow(card); }
    finally { this.active--; this.lastActive = performance.now(); }
  }

  async renderNow(card) {
    const template = templateOr(card.template);
    const c = toRenderText(card);
    let art = { artPath: null, artPlacement: null, notes: [], cleanup: () => {} };
    if (card.artId) {
      art = await this.placement.forCard(card, template, {
        artFile: this.uploads.path(card.artId),
        sourceFile: card.sourceId ? this.uploads.path(card.sourceId) : null,
        key: placementKey(card.sourceId, card.artId, template),
      });
    }
    const { symbol, setSymbolPath } = this.symbolFor(card, c.footer?.rarity);
    const t0 = performance.now();
    try {
      const png = await this.engine.render(c, { artPath: art.artPath, template, setSymbolPath, artPlacement: art.artPlacement });
      const notes = [...art.notes];
      if (png.nameFit < NAME_FIT_WARN) notes.push(nameNote(png.nameFit));
      if (png.textDropped) notes.push('This token frame has no text box, so the rules text isn\'t shown. Choose a frame with a text box to show it.');
      return { png, notes, symbol, nameFit: png.nameFit ?? 1, layout: { nameFit: png.nameFit ?? 1, ptAvoided: !!png.ptAvoided, tokenText: png.tokenText, prof: png.prof }, ms: Math.round(performance.now() - t0) };
    } finally { art.cleanup(); }
  }

  /**
   * The symbol the card shows (the card symbol rule, src/domain/card-symbol.js) with the settings as they are now:
   * {symbol: its key, as stored with each saved image (symbolKey), setSymbolPath: the file to draw, null for the star}.
   */
  symbolFor(card, rarity = card.footer?.rarity || 'C') {
    const settings = this.settings?.get() || {};
    const exists = (id) => !!this.symbols?.path(id);
    const s = cardSymbol(card, { assigned: settings.assignedSymbols, defaultSymbol: settings.defaultSetSymbol, exists });
    const setSymbolPath = s.kind === 'setSymbol' ? this.symbols.path(s.id, rarity) : s.kind === 'upload' ? this.uploads.path(s.id) : null;
    return { symbol: symbolKey(s), setSymbolPath };
  }

  /** The key of the symbol the card shows now (symbolFor): compared with the one its saved image was rendered with. */
  symbolOf(card) { return this.symbolFor(card).symbol; }
}

/** A background render waits until no render the user is waiting for has run for this long. */
const BACKGROUND_QUIET_MS = 1500;

/** Below this the name is noticeably smaller than on other cards: tell the user (editor notes, batch warnings). */
export const NAME_FIT_WARN = 0.75;
export const nameNote = (fit) => `The name is shrunk to ${Math.round(fit * 100)}% to fit beside the mana cost; a shorter name will look more like a printed card.`;

/**
 * The card without its original card image (opened from an image): no source, crop or "match original" placement.
 * Art matched to the original keeps its exact place, as a zoom/offset on the plain fit. → {card, notes}
 */
RenderService.prototype.unlinkSource = async function unlinkSource(card) {
  const next = { ...card, sourceId: null, sourceTemplate: null, cropId: null, artMode: 'fit' };
  const notes = [];
  const template = templateOr(card.template);
  if (card.sourceId && card.artId && card.artMode === 'match' && card.artId !== card.cropId && template === (card.sourceTemplate || 'regular')) {
    const artFile = this.uploads.path(card.artId);
    const { placement } = await this.placement.findOnSource(this.uploads.path(card.sourceId), artFile, template, placementKey(card.sourceId, card.artId, template));
    if (placement) {
      const zoom = Math.min(10, Math.max(0.1, Number(card.artScale) || 1));
      let p = adjustPlacement(template, placement, { zoom, dx: Number(card.artOffsetX) || 0, dy: Number(card.artOffsetY) || 0 });
      let file = artFile;
      // edges the art doesn't reach were filled from the original at render time: keep them, as a new art image
      const filled = await this.placement.fillFromSource({ source: this.uploads.path(card.sourceId), artFile, template, placement: p });
      try {
        if (filled.gaps.length) {
          const up = await this.uploads.upload(await fs.promises.readFile(filled.artFile), 'art.png');
          Object.assign(next, { artId: up.id, artName: card.artName ? `${card.artName} (with edges from the original)` : 'Art with edges from the original' });
          file = this.uploads.path(up.id); p = filled.placement;
          notes.push(`Edges the art didn't reach (${filled.gaps.join(', ')}) were filled from the original card; that fill is now part of the art.`);
        }
      } finally { filled.cleanup(); }
      const m = await sharp(file).metadata();
      const a = adjustmentFor(template, p, m.width, m.height);
      Object.assign(next, { artInfo: { width: m.width, height: m.height }, artScale: Math.round(a.zoom * 10000) / 10000, artOffsetX: Math.round(a.dx), artOffsetY: Math.round(a.dy) });
    } else notes.push('The art wasn\'t found on the original card, so it is now fitted to the art window.');
  }
  return { card: next, notes };
};

/** Cache key for "this art on this source card image in this frame". */
export const placementKey = (sourceId, artId, template) => `${sourceId}|${artId}|${template}`;
