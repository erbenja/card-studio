// Static files the Studio serves: the web UI and Card Conjurer's mana symbol images.
import fs from 'node:fs';
import path from 'node:path';
import { notFound } from '../domain/errors.js';
import { IMAGE_TYPES } from './upload-service.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', ...IMAGE_TYPES };

export class AssetService {
  constructor({ uiDir, ccRoot }) { Object.assign(this, { uiDir, ccRoot }); }

  /** A file of the web UI ('' = index.html). */
  async ui(rel) {
    const file = path.join(this.uiDir, rel || 'index.html');
    if (!file.startsWith(this.uiDir + path.sep) || !fs.existsSync(file)) throw notFound();
    return { data: await fs.promises.readFile(file), type: TYPES[path.extname(file)] || 'application/octet-stream' };
  }

  /** A mana symbol SVG by name (letters/digits only). */
  async symbol(name) {
    const file = path.join(this.ccRoot, 'img/manaSymbols', `${name}.svg`);
    if (!/^[+-]?[a-z0-9]+$/.test(name) || !fs.existsSync(file)) throw notFound(); // +1 / -2: loyalty symbols
    return { data: await fs.promises.readFile(file), type: 'image/svg+xml' };
  }
}
