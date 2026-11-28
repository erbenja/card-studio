// Studio card → PNG with Card Conjurer: text from the card record, art placed by ArtPlacementService.
import { toRenderText } from '../domain/card.js';
import { templateOr } from '../domain/templates.js';

export class RenderService {
  /** @param {{engine: {render(c, opts)}, placement: import('./art-placement-service.js').ArtPlacementService, uploads: import('./upload-service.js').UploadService}} deps */
  constructor({ engine, placement, uploads, symbols = null }) { Object.assign(this, { engine, placement, uploads, symbols }); }

  /** @returns {{png: Buffer, notes: string[], ms: number}} */
  async render(card) {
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
    // a ready-made design in the card's rarity, an uploaded image, or (null) the default star
    const setSymbolPath = !c.footer ? null : card.setSymbolPreset ? this.symbols?.path(card.setSymbolPreset, c.footer.rarity) ?? null
      : card.setSymbolId ? this.uploads.path(card.setSymbolId) : null;
    const t0 = performance.now();
    try {
      const png = await this.engine.render(c, { artPath: art.artPath, template, setSymbolPath, artPlacement: art.artPlacement });
      return { png, notes: art.notes, ms: Math.round(performance.now() - t0) };
    } finally { art.cleanup(); }
  }
}

/** Cache key for "this art on this source card image in this frame". */
export const placementKey = (sourceId, artId, template) => `${sourceId}|${artId}|${template}`;
