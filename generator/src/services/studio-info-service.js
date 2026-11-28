// What the UI needs to know about this Studio: frame templates (art window sizes), card size, OCR availability.
import { TEMPLATES, CARD_SIZE, artBox } from '../domain/templates.js';

export class StudioInfoService {
  constructor({ ocrAvailable }) { this.ocrAvailable = ocrAvailable; }
  config() {
    return { templates: Object.fromEntries(Object.keys(TEMPLATES).map((t) => [t, { artBox: artBox(t) }])), cardSize: CARD_SIZE, ocr: this.ocrAvailable };
  }
}
