// What the UI needs to know about this Studio: its version, frame templates (art window sizes), card size, OCR availability.
import fs from 'node:fs';
import { TEMPLATES, CARD_SIZE, artBox } from '../domain/templates.js';
import { notFound } from '../domain/errors.js';

export class StudioInfoService {
  constructor({ ocrAvailable, version, changelogFile = null }) { Object.assign(this, { ocrAvailable, version, changelogFile }); }
  config() {
    return { version: this.version, templates: Object.fromEntries(Object.keys(TEMPLATES).map((t) => [t, { artBox: artBox(t) }])), cardSize: CARD_SIZE, ocr: this.ocrAvailable };
  }

  /** The changelog (Markdown), for What's new: {version, text}. */
  async changelog() {
    try { return { version: this.version, text: await fs.promises.readFile(this.changelogFile, 'utf8') }; }
    catch { throw notFound('the changelog is not included in this build'); }
  }
}
