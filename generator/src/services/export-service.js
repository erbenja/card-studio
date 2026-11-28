// Downloading several items at once: saved cards' PNGs (named after the cards) or art library originals (named as
// they were added), each set in one ZIP.
import path from 'node:path';
import { downloadName, safeFileName } from '../domain/card.js';
import { badRequest, notFound } from '../domain/errors.js';
import { zip } from '../util/zip.js';
import { IMAGE_TYPES } from './upload-service.js';

/** Download name of an art item: its original name, with the extension of the stored file (its real type). */
export function artFileName(item, used) {
  const ext = path.extname(item.id).toLowerCase();
  return safeFileName(path.basename(item.name || 'art', path.extname(item.name || '')), ext, used, 'art');
}

export class ExportService {
  constructor({ cards, cardImages, art, uploads }) { Object.assign(this, { cards, cardImages, art, uploads }); }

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

  /** ZIP of the given art library items' original files; ids not in the library are skipped. */
  async artZip(ids) {
    if (!Array.isArray(ids) || !ids.length) throw badRequest('no art given');
    const used = new Set(), files = [];
    for (const id of ids) {
      const item = typeof id === 'string' ? await this.art.get(id) : null;
      if (!item || !this.uploads.exists(item.id)) continue;
      files.push({ name: artFileName(item, used), data: await this.uploads.read(item.id) });
    }
    if (!files.length) throw notFound('none of this art is in the library');
    return zip(files);
  }

  /** One art library item's original file: {name (download name), type, data}. */
  async artFile(id) {
    const item = await this.art.get(id);
    if (!item || !this.uploads.exists(item.id)) throw notFound('art not in library');
    const name = artFileName(item, new Set());
    return { name, type: IMAGE_TYPES[path.extname(name)] || 'application/octet-stream', data: await this.uploads.read(item.id) };
  }
}
