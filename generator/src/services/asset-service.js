// Static files the Studio serves: the web UI and Card Conjurer's mana symbol images.
import fs from 'node:fs';
import path from 'node:path';
import { notFound } from '../domain/errors.js';
import { IMAGE_TYPES } from './upload-service.js';
import { fileURLToPath } from 'node:url';

/** Pure domain modules the web UI imports too, served at /ui/<path> (one copy of each rule for server and UI). */
const SHARED = { 'domain/card-symbol.js': fileURLToPath(new URL('../domain/card-symbol.js', import.meta.url)) };

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', ...IMAGE_TYPES };

export class AssetService {
  constructor({ uiDir, ccRoot, version }) { Object.assign(this, { uiDir, ccRoot, version }); }

  /** A file of the web UI ('' = index.html), or a shared domain module (SHARED). */
  async ui(rel) {
    const file = SHARED[rel] || path.join(this.uiDir, rel || 'index.html');
    if (!SHARED[rel] && (!file.startsWith(this.uiDir + path.sep) || !fs.existsSync(file))) throw notFound();
    let data = await fs.promises.readFile(file);
    // The page carries the version it belongs to (%VERSION%: a <meta> the UI reads, and ?v= on its script and styles,
    // so an updated app never runs with an old cached copy of them).
    if (path.basename(file) === 'index.html') data = Buffer.from(data.toString('utf8').replaceAll('%VERSION%', this.version));
    return { data, type: TYPES[path.extname(file)] || 'application/octet-stream' };
  }

  /** A mana symbol SVG by name (letters/digits only). */
  async symbol(name) {
    const file = path.join(this.ccRoot, 'img/manaSymbols', `${name}.svg`);
    if (!/^[+-]?[a-z0-9]+$/.test(name) || !fs.existsSync(file)) throw notFound(); // +1 / -2: loyalty symbols
    return { data: await fs.promises.readFile(file), type: 'image/svg+xml' };
  }
}
