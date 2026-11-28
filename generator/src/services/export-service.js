// Downloading several saved cards at once: their PNGs in one ZIP, named after the cards.
import { downloadName } from '../domain/card.js';
import { badRequest, notFound } from '../domain/errors.js';
import { zip } from '../util/zip.js';

export class ExportService {
  constructor({ cards, cardImages }) { Object.assign(this, { cards, cardImages }); }

  /** ZIP of the given cards' PNGs; cards that don't exist are skipped. */
  async zip(ids) {
    if (!Array.isArray(ids) || !ids.length) throw badRequest('no cards given');
    const used = new Set(), files = [];
    for (const id of ids) {
      const key = `${id}.png`;
      if (!this.cardImages.exists(key)) continue; // also validates the id
      const rec = await this.cards.get(id);
      if (!rec) continue;
      files.push({ name: downloadName(rec.card, used), data: await this.cardImages.read(key) });
    }
    if (!files.length) throw notFound('none of these cards exist');
    return zip(files);
  }
}
