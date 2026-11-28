// Tesseract OCR (tesseract.js: WebAssembly in a worker thread, no external program), same result format as the
// platform helpers (see tools/ocr.swift): [{ text, confidence, box, chars: [{ i, c, box }] }] with boxes normalized
// [x, y, w, h], top-left origin. Used where the platform OCR is missing or can't start (see ocr.js); less accurate
// than Apple Vision / Windows OCR. Fully offline: the English model comes from the @tesseract.js-data/eng package.
import { createRequire } from 'node:module';
import path from 'node:path';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
// In a packaged desktop app these files are unpacked next to app.asar (electron-builder.yml asarUnpack), but resolved
// paths still point into the archive; a worker thread script and the model must be read from the real files.
const unpacked = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
// LSTM "best_int" model: ~3 MB, the accurate one (the plain 4.0.0 model adds the legacy engine, unused here)
const LANG_PATH = unpacked(path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int'));
const MIN_WIDTH = 2010; // Tesseract reads small print better when upscaled; card images are normalized to this width

// Tesseract reads frame texture and art as text when given the whole card, so only the text areas of the M15 layout
// (also the borderless frame's; same bands as LAYOUT in extract-card.js) are read, each with a fitting page mode.
// Card fractions; each area is cropped and read on its own (Tesseract's word boxes are unreliable when it is given a
// rectangle of the whole image), boxes are shifted back to whole-card coordinates. `keep`: only this part of the text.
// `beleren`: set in the Beleren face, whose capital I Tesseract often reads as "[" (e.g. "[ron" for "Iron").
const REGIONS = [ // inside the bars and boxes: their borders read as "|" or as noise
  { name: 'title', x: 0.075, y: 0.049, w: 0.855, h: 0.05, psm: 'SPARSE_TEXT', keep: /[^\s‘’'"`|].*/, beleren: true }, // sparse keeps name and mana symbols apart
  { name: 'type', x: 0.075, y: 0.566, w: 0.85, h: 0.047, psm: 'SPARSE_TEXT', beleren: true },
  { name: 'rules', x: 0.075, y: 0.618, w: 0.85, h: 0.307, psm: 'SINGLE_BLOCK' },
  { name: 'pt', x: 0.8, y: 0.888, w: 0.13, h: 0.05, psm: 'SINGLE_LINE', keep: /[\dX*+-]+\/[\dX*+-]+/ },
  { name: 'footer', x: 0.03, y: 0.932, w: 0.94, h: 0.058, psm: 'SPARSE_TEXT' },
];

/** Whether tesseract.js and its English model are installed. */
export function tesseractAvailable() {
  try { require.resolve('tesseract.js'); require.resolve('@tesseract.js-data/eng/package.json'); return true; } catch { return false; }
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;

const GAP = 1.2; // a gap wider than this many line heights splits a line (name | mana cost, footer left | right)
const MIN_CONFIDENCE = 0.5; // below this a line is almost always frame texture or art read as text

/**
 * Tesseract's block tree → helper protocol lines. `w`/`h`: size of the whole image (for normalizing); `dx`/`dy`:
 * where the image Tesseract read sits in it. Lines are split at wide gaps, like Vision reports a card's name and its
 * mana-cost digits as separate lines.
 */
export function linesFromTesseract(blocks, w, h, dx = 0, dy = 0) {
  const box = (b) => [round6((b.x0 + dx) / w), round6((b.y0 + dy) / h), round6((b.x1 - b.x0) / w), round6((b.y1 - b.y0) / h)];
  const out = [];
  for (const block of blocks || []) for (const para of block.paragraphs || []) for (const line of para.lines || []) {
    if ((line.confidence ?? 0) / 100 < MIN_CONFIDENCE) continue;
    const lineH = line.bbox.y1 - line.bbox.y0;
    let seg = null;
    const flush = () => {
      if (seg?.text) out.push({ text: seg.text, confidence: round6((line.confidence ?? 0) / 100), box: box(seg.bbox), chars: seg.chars });
      seg = null;
    };
    for (const word of line.words || []) {
      const wt = (word.text || '').trim();
      if (!wt) continue;
      if (seg && word.bbox.x0 - seg.bbox.x1 > GAP * lineH) flush();
      seg ??= { text: '', chars: [], bbox: { ...word.bbox } };
      if (seg.text) seg.text += ' ';
      const syms = (word.symbols || []).filter((s) => s.text && s.text.trim());
      if (syms.length && syms.map((s) => s.text).join('') === wt) {
        // symbol boxes give each character its own position
        let k = 0;
        for (const s of syms) for (const c of s.text) seg.chars.push({ i: seg.text.length + k++, c, box: box(s.bbox) });
      } else {
        // symbols don't line up with the word text: every character gets the word's box (split evenly downstream)
        for (let k = 0; k < wt.length; k++) seg.chars.push({ i: seg.text.length + k, c: wt[k], box: box(word.bbox) });
      }
      seg.text += wt;
      seg.bbox = { x0: Math.min(seg.bbox.x0, word.bbox.x0), y0: Math.min(seg.bbox.y0, word.bbox.y0), x1: Math.max(seg.bbox.x1, word.bbox.x1), y1: Math.max(seg.bbox.y1, word.bbox.y1) };
    }
    flush();
  }
  return out;
}

/** A Tesseract worker. Returns ocr(file) → lines, plus ocr.close(). Requests run one at a time. */
export function createTesseractOcr() {
  const ready = (async () => {
    const { createWorker, OEM, PSM } = await import('tesseract.js');
    const workerPath = unpacked(path.join(path.dirname(require.resolve('tesseract.js/package.json')), 'src', 'worker-script', 'node', 'index.js'));
    const worker = await createWorker('eng', OEM.LSTM_ONLY, { langPath: LANG_PATH, workerPath, cacheMethod: 'none', gzip: true });
    return { worker, PSM };
  })();
  let queue = Promise.resolve();
  const ocr = (file) => {
    const job = queue.then(async () => {
      const { worker, PSM } = await ready;
      const meta = await sharp(file).rotate().metadata();
      const width = Math.max(meta.autoOrient?.width || meta.width, MIN_WIDTH);
      const { data: img, info } = await sharp(file).rotate().flatten({ background: '#fff' }).resize({ width, withoutEnlargement: false })
        .greyscale().png().toBuffer({ resolveWithObject: true });
      const lines = [];
      for (const r of REGIONS) {
        await worker.setParameters({ tessedit_pageseg_mode: PSM[r.psm] });
        const rect = { left: Math.round(r.x * info.width), top: Math.round(r.y * info.height), width: Math.round(r.w * info.width), height: Math.round(r.h * info.height) };
        const crop = await sharp(img).extract(rect).png().toBuffer();
        const { data } = await worker.recognize(crop, {}, { blocks: true, text: false, hocr: false, tsv: false });
        for (let line of linesFromTesseract(data.blocks, info.width, info.height, rect.left, rect.top)) {
          if (r.beleren) {
            const text = line.text.replace(/\[(?=[a-z])/g, 'I');
            line = { ...line, text, chars: line.chars.map((c) => ({ ...c, c: text[c.i] ?? c.c })) };
          }
          if (!r.keep) { lines.push(line); continue; }
          const m = line.text.match(r.keep);
          if (m) lines.push({ ...line, text: m[0], chars: line.chars.filter((c) => c.i >= m.index && c.i < m.index + m[0].length).map((c) => ({ ...c, i: c.i - m.index })) });
        }
      }
      return lines;
    });
    queue = job.catch(() => {});
    return job;
  };
  ocr.close = () => { ready.then(({ worker }) => worker.terminate()).catch(() => {}); };
  return ocr;
}
