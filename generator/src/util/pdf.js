// Print sheets: card images laid out at their real size on A4 pages, as a PDF. The images go in losslessly at their
// full resolution (a 2010x2814 render prints at ~804 DPI), so the printer gets every pixel of the card.
import sharp from 'sharp';

const PT_PER_MM = 72 / 25.4;
export const A4 = { w: 210 * PT_PER_MM, h: 297 * PT_PER_MM };
// A Magic card is 2.5 x 3.5 in (63.5 x 88.9 mm) — the same proportions as Card Conjurer's 2010x2814 renders.
export const CARD = { w: 2.5 * 72, h: 3.5 * 72 };
export const MARGIN = 5 * PT_PER_MM;       // smallest page margin: most printers can't print closer to the edge
export const MAX_GAP_MM = 10;
const MARK = 5 * PT_PER_MM;               // crop mark length (shorter when the margin is narrow), in the page margin
const MARK_GAP = 1 * PT_PER_MM;           // between the cards and the marks

/**
 * Where the cards go on a page for a gap (mm) between them: as many columns and rows as fit inside the margins,
 * centered. Edge to edge (gap 0) that is 3 x 3 = 9 cards; from a 4.75 mm gap on, 2 x 3 = 6.
 */
export function sheetLayout(gapMm = 0) {
  const gap = gapMm * PT_PER_MM;
  const fit = (page, card) => Math.max(1, Math.floor((page - 2 * MARGIN + gap) / (card + gap)));
  const cols = fit(A4.w, CARD.w), rows = fit(A4.h, CARD.h);
  const x0 = (A4.w - cols * CARD.w - (cols - 1) * gap) / 2, y0 = (A4.h - rows * CARD.h - (rows - 1) * gap) / 2;
  return { cols, rows, perPage: cols * rows, gap, x0, y0 };
}

/**
 * One image as a PDF image XObject: an 8-bit RGB PNG whose IDAT data goes in as is (FlateDecode + PNG predictors),
 * so nothing is resampled or recompressed lossily. Transparent corners become white (paper).
 */
async function pdfImage(png) {
  // Level 6: lossless like 9, only ~6% bigger, but ~9x faster (0.4 s instead of 3.5 s per card)
  const { data, info } = await sharp(png).flatten({ background: '#ffffff' }).toColourspace('srgb').removeAlpha()
    .png({ compressionLevel: 6, adaptiveFiltering: true, palette: false, progressive: false })
    .toBuffer({ resolveWithObject: true });
  const idat = [];
  for (let o = 8; o < data.length;) { // PNG chunks after the 8-byte signature: length, type, data, CRC
    const len = data.readUInt32BE(o), type = data.toString('latin1', o + 4, o + 8);
    if (type === 'IDAT') idat.push(data.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  return { width: info.width, height: info.height, data: Buffer.concat(idat) };
}

const num = (n) => +n.toFixed(3);

/** Crop marks for one page of `count` cards: short lines in the margin in line with every card edge. */
function cropMarks({ cols: maxCols, gap, x0, y0 }, count) {
  const cols = Math.min(count, maxCols), rows = Math.ceil(count / maxCols);
  const xs = new Set(), ys = new Set(); // with no gap, neighbouring cards share an edge (one mark)
  for (let c = 0; c < cols; c++) { const x = x0 + c * (CARD.w + gap); xs.add(num(x)); xs.add(num(x + CARD.w)); }
  for (let r = 0; r < rows; r++) { const y = A4.h - y0 - r * (CARD.h + gap); ys.add(num(y)); ys.add(num(y - CARD.h)); }
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.max(...ys), bottom = Math.min(...ys);
  const markX = Math.min(MARK, left - MARK_GAP - 1), markY = Math.min(MARK, A4.h - top - MARK_GAP - 1); // stay on the page
  const lines = [];
  for (const x of xs) lines.push([x, top + MARK_GAP, x, top + MARK_GAP + markY], [x, bottom - MARK_GAP, x, bottom - MARK_GAP - markY]);
  for (const y of ys) lines.push([left - MARK_GAP, y, left - MARK_GAP - markX, y], [right + MARK_GAP, y, right + MARK_GAP + markX, y]);
  return `0 G 0.25 w ${lines.map(([a, b, c, d]) => `${num(a)} ${num(b)} m ${num(c)} ${num(d)} l`).join(' ')} S`;
}

/**
 * pngs: [Buffer] card images (the same Buffer may repeat, for copies) -> Buffer with a PDF of A4 pages with the
 * cards at 63.5 x 88.9 mm, centered. gap: mm between cards (0 = edge to edge, one cut between neighbours);
 * cropMarks: lines in the margin in line with the card edges. onProgress(done, total): after each distinct image is
 * converted (the slow part).
 */
export async function printSheetPdf(pngs, { gap: gapMm = 0, cropMarks: marks = true, onProgress = () => {} } = {}) {
  const layout = sheetLayout(gapMm), { perPage, cols, gap, x0, y0 } = layout; // x0/y0 from the top-left
  const images = new Map(); // one image object per distinct card, drawn as often as it repeats
  const total = new Set(pngs).size;
  const objects = []; // index i is object i + 1
  const add = (body) => { objects.push(body); return objects.length; };
  const catalog = add(null), pages = add(null), kids = [];
  for (let p = 0; p < pngs.length; p += perPage) {
    const batch = pngs.slice(p, p + perPage), xobjects = [], draw = [];
    for (const [i, png] of batch.entries()) {
      let ref = images.get(png);
      if (!ref) {
        const img = await pdfImage(png);
        ref = add([`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB`
          + ` /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${img.width} >>`
          + ` /Length ${img.data.length} >>`, img.data]);
        images.set(png, ref);
        onProgress(images.size, total);
      }
      const name = `/Im${i}`, col = i % cols, row = Math.floor(i / cols);
      const x = x0 + col * (CARD.w + gap), y = A4.h - y0 - row * (CARD.h + gap) - CARD.h; // PDF y grows upwards
      xobjects.push(`${name} ${ref} 0 R`);
      draw.push(`q ${num(CARD.w)} 0 0 ${num(CARD.h)} ${num(x)} ${num(y)} cm ${name} Do Q`);
    }
    const content = Buffer.from(`${draw.join('\n')}\n${marks ? `${cropMarks(layout, batch.length)}\n` : ''}`, 'latin1');
    const stream = add([`<< /Length ${content.length} >>`, content]);
    kids.push(add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${num(A4.w)} ${num(A4.h)}]`
      + ` /Resources << /XObject << ${xobjects.join(' ')} >> >> /Contents ${stream} 0 R >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R /ViewerPreferences << /PrintScaling /None >> >>`; // print at 100%
  objects[pages - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  const parts = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')], offsets = [];
  let size = parts[0].length;
  const push = (buf) => { parts.push(buf); size += buf.length; };
  objects.forEach((body, i) => {
    offsets.push(size);
    if (Array.isArray(body)) {
      push(Buffer.from(`${i + 1} 0 obj\n${body[0]}\nstream\n`, 'latin1')); push(body[1]); push(Buffer.from('\nendstream\nendobj\n', 'latin1'));
    } else push(Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, 'latin1'));
  });
  const xref = size;
  push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
    + `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}
