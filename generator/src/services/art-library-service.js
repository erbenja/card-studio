// The art library: original (full-resolution) art kept to pair with cards. Identical files are stored once.
// Art files live in the uploads store so a library id works directly as a card's artId.
import crypto from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';
import { badRequest, notFound, unsupported } from '../domain/errors.js';
import { imageExt } from './upload-service.js';

const THUMB = 320; // thumbnail long side (library grid + matching fingerprints)
export const thumbKey = (id) => `${id}.webp`;
export const artView = (i) => ({ ...i, url: `/api/file/${i.id}`, thumb: `/api/art/${i.id}/thumb` });

export class ArtLibraryService {
  /** @param {{art, uploads, artThumbs, cards?, onRemove?: (id) => void}} deps  cards: card records (renames reach them) */
  constructor({ art, uploads, artThumbs, cards = null, onRemove = () => {} }) { Object.assign(this, { art, uploads, artThumbs, cards, onRemove }); }

  async list() { return (await this.art.list()).map(artView); }
  async items() { return this.art.list(); }
  async get(id) { return this.art.get(id); }
  async size() { return (await this.art.list()).length; }

  /** Add an image file named `name`. Returns the library item ({duplicate: true} when already there). */
  async add(buf, name = 'art.png') {
    name = path.basename(name);
    const ext = imageExt(name, { allowSvg: false });
    const hash = crypto.createHash('sha1').update(buf).digest('hex');
    const existing = await this.art.findByHash(hash);
    if (existing) return artView({ ...existing, duplicate: true });
    const meta = await sharp(buf).metadata().catch(() => null);
    if (!meta || !meta.width) throw unsupported('not a readable image');
    const id = await this.uploads.put(buf, ext);
    await this.artThumbs.write(thumbKey(id), await sharp(buf).rotate().resize(THUMB, THUMB, { fit: 'inside' }).webp({ quality: 82 }).toBuffer());
    const [w, h] = (meta.orientation || 1) >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
    const item = { id, name: name || id, width: w, height: h, hash, added: new Date().toISOString() };
    await this.art.add(item);
    return artView(item);
  }

  /** Remove from the library. The file is kept: saved cards may still use it. */
  async remove(id) {
    await this.#require(id);
    await this.art.remove(id);
    this.onRemove(id);
    return { ok: true };
  }

  /** Rename art. Cards using it get the new name too (it is only shown in the editor; nothing is re-rendered). */
  async rename(id, name) {
    await this.#require(id);
    name = String(name ?? '').replace(/[\\/\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!name) throw badRequest('the art needs a name');
    const item = await this.art.rename(id, name);
    if (this.cards) for (const rec of await this.cards.list()) if (rec.card.artId === id && rec.card.artName !== name) await this.cards.put(rec.id, { ...rec.card, artName: name }, rec.updated);
    return artView(item);
  }

  async thumb(id) {
    await this.#require(id);
    return { data: await this.artThumbs.read(thumbKey(id)), type: 'image/webp' };
  }
  thumbPath(id) { return this.artThumbs.path(thumbKey(id)); }

  async #require(id) {
    const item = await this.art.get(id);
    if (!item) throw notFound('not in the art library');
    return item;
  }
}
