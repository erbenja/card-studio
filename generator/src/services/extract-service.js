// Uploaded card image → editable card: text via OCR, the art cropped from the image (kept as an upload so it can be
// used as fallback art), and the original art looked up in the art library.
import fs from 'node:fs';
import path from 'node:path';
import { extractCard } from '../engines/extract-card.js';
import { fromExtraction } from '../domain/card.js';
import { unavailable } from '../domain/errors.js';

export class ExtractService {
  /** @param {{ocr, uploads, pairing, library, workDir, cropsDir}} deps  ocr: running OCR server or null */
  constructor({ ocr, uploads, pairing, library, workDir, cropsDir }) { Object.assign(this, { ocr, uploads, pairing, library, workDir, cropsDir }); }

  get available() { return !!this.ocr; }

  async extract(sourceId) {
    if (!this.ocr) throw unavailable('OCR helper missing — run "npm run build:ocr"');
    const file = this.uploads.path(sourceId);
    const t0 = performance.now();
    const r = await extractCard(file, { outDir: this.workDir, cropsDir: this.cropsDir, ocr: this.ocr });
    // the art crop becomes an upload of its own so the UI can use / restore it as art
    const cropSrc = path.join(this.workDir, r.artCrop);
    const crop = await this.uploads.store(await fs.promises.readFile(cropSrc), '.png');
    fs.rmSync(cropSrc, { force: true });
    // the original art from the library (the crop is only a fallback: on full-art cards it includes text boxes)
    const t1 = performance.now();
    const { art, ranked } = await this.pairing.findForSource(sourceId, r.template, r.name);
    return {
      card: fromExtraction(r, { sourceId, cropId: crop.id, artId: art?.id }),
      crop, art, librarySize: await this.library.size(), candidates: ranked.slice(0, 5).map((c) => ({ id: c.id, name: c.name, score: c.score })),
      warnings: r.warnings, ms: Math.round(performance.now() - t0), matchMs: Math.round(performance.now() - t1),
    };
  }
}
