// Uploaded images: type check, decode check, storage, and serving them back.
import path from 'node:path';
import sharp from 'sharp';
import { notFound, unsupported } from '../domain/errors.js';

export const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.svg': 'image/svg+xml' };

/** Normalized extension of an image file name, or throws 415. */
export function imageExt(name, { allowSvg = true } = {}) {
  const ext = path.extname(name || '').toLowerCase();
  if (!IMAGE_TYPES[ext] || (!allowSvg && ext === '.svg')) {
    throw unsupported(`unsupported file type "${ext}" (use ${allowSvg ? 'PNG, JPG, WebP, AVIF, GIF or SVG' : 'PNG, JPG, WebP, AVIF or GIF'})`);
  }
  return ext === '.jpeg' ? '.jpg' : ext;
}

export class UploadService {
  constructor({ uploads }) { this.uploads = uploads; }

  /** Store an uploaded image named `name`. */
  async upload(buf, name) { return this.store(buf, imageExt(name)); }

  /** Store image bytes with a known extension → {id, width, height, url}. */
  async store(buf, ext) {
    const id = await this.uploads.put(buf, ext);
    const m = await sharp(this.uploads.path(id)).metadata().catch(() => null);
    if (!m) { this.uploads.delete(id); throw unsupported('not a readable image'); }
    return { id, width: m.width, height: m.height, url: `/api/file/${id}` };
  }

  /** {data, type} of an uploaded file. */
  async file(id) {
    if (!this.uploads.exists(id)) throw notFound();
    return { data: await this.uploads.read(id), type: IMAGE_TYPES[path.extname(id)] };
  }

  /** Absolute path of an uploaded file (validated id). */
  path(id) { return this.uploads.path(id); }
  exists(id) { return this.uploads.exists(id); }
}
