// Downloading several items at once: saved cards' PNGs (named after the cards) or art library originals (named as
// they were added), each set in one ZIP; or saved cards on A4 print sheets (PDF).
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { downloadName, safeFileName } from '../domain/card.js';
import { badRequest, notFound } from '../domain/errors.js';
import { zip } from '../util/zip.js';
import { printSheetPdf, MAX_GAP_MM } from '../util/pdf.js';
import { IMAGE_TYPES } from './upload-service.js';

const PRINT_JOB_TTL = 15 * 60 * 1000; // a finished print job's PDF waits this long to be downloaded

/** Download name of an art item: its original name, with the extension of the stored file (its real type). */
export function artFileName(item, used) {
  const ext = path.extname(item.id).toLowerCase();
  return safeFileName(path.basename(item.name || 'art', path.extname(item.name || '')), ext, used, 'art');
}

export class ExportService {
  constructor({ cards, cardImages, art, uploads }) { Object.assign(this, { cards, cardImages, art, uploads }); this.printJobs = new Map(); }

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

  /**
   * Start making A4 print sheets (a PDF) with the given cards at their real size, in the given order; missing cards
   * are skipped. gap: mm between cards (0–10); cropMarks: on unless false; copies: how many of each card (1–20, side
   * by side). Returns {id, total} at once; printJob(id) tells the progress and printPdf(id) hands over the PDF.
   */
  async startPrint(ids, { gap = 0, cropMarks = true, copies = 1 } = {}) {
    if (!Array.isArray(ids) || !ids.length) throw badRequest('no cards given');
    if (typeof gap !== 'number' || !(gap >= 0 && gap <= MAX_GAP_MM)) throw badRequest(`gap must be 0–${MAX_GAP_MM} mm`);
    if (!Number.isInteger(copies) || copies < 1 || copies > 20) throw badRequest('copies must be 1–20');
    const pngs = [], read = new Map();
    for (const id of ids) {
      if (!read.has(id)) {
        const key = `${id}.png`; // exists() also validates the id
        read.set(id, this.cardImages.exists(key) && await this.cards.get(id) ? await this.cardImages.read(key) : null);
      }
      if (read.get(id)) for (let i = 0; i < copies; i++) pngs.push(read.get(id));
    }
    if (!pngs.length) throw notFound('none of these cards exist');
    const id = randomBytes(8).toString('hex');
    const job = { done: 0, total: new Set(pngs).size, pdf: null, error: null };
    this.printJobs.set(id, job);
    const forget = () => setTimeout(() => this.printJobs.delete(id), PRINT_JOB_TTL).unref();
    printSheetPdf(pngs, { gap, cropMarks: cropMarks !== false, onProgress: (done) => { job.done = done; } })
      .then((pdf) => { job.pdf = pdf; }, (e) => { job.error = e.message; })
      .finally(forget);
    return { id, total: job.total };
  }

  /** Progress of a print job: {done, total, ready, error}. */
  printJob(id) {
    const job = this.printJobs.get(id);
    if (!job) throw notFound('no such print job (it may have expired)');
    return { done: job.done, total: job.total, ready: !!job.pdf, error: job.error };
  }

  /** The finished PDF of a print job; the job is gone afterwards. */
  printPdf(id) {
    const job = this.printJobs.get(id);
    if (!job) throw notFound('no such print job (it may have expired)');
    if (!job.pdf) throw badRequest(job.error || 'the print sheets are not ready yet');
    this.printJobs.delete(id);
    return job.pdf;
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
