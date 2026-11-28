// Binary files (images) in a plain directory, addressed by validated keys. Used by every store backend:
// records may move to a database, images stay files.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { badRequest } from '../domain/errors.js';

export class BlobStore {
  /** @param {string} dir  @param {{pattern: RegExp, label: string}} keys  allowed keys (no paths, no traversal) */
  constructor(dir, { pattern, label }) {
    Object.assign(this, { dir, pattern, label });
    fs.mkdirSync(dir, { recursive: true });
  }
  /** Absolute path for a key; throws 400 for keys that don't match the pattern. */
  path(key) {
    if (!this.pattern.test(key || '')) throw badRequest(`bad ${this.label}`);
    return path.join(this.dir, key);
  }
  exists(key) { return fs.existsSync(this.path(key)); }
  read(key) { return fs.promises.readFile(this.path(key)); }
  async write(key, buf) { await fs.promises.writeFile(this.path(key), buf); return key; }
  /** Store under a new random key `<32 hex><ext>`. */
  async put(buf, ext) { return this.write(crypto.randomBytes(16).toString('hex') + ext, buf); }
  delete(key) { fs.rmSync(this.path(key), { force: true }); }
}

export const KEYS = {
  upload: { pattern: /^[a-f0-9]{32}\.(png|jpe?g|webp|avif|gif|svg)$/, label: 'file id' },
  cardImage: { pattern: /^[a-f0-9]{16}\.(png|webp)$/, label: 'card id' },
  artThumb: { pattern: /^[a-f0-9]{32}\.(png|jpe?g|webp|avif|gif)\.webp$/, label: 'art id' },
};
