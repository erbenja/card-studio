// Per-card text extraction (name, mana cost, type, rules, flavor, P/T) from M15-style card images,
// plus an art crop. Used by extract.js (directly or from worker threads).
import sharp from 'sharp';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findSymbols, textSlant } from './symbols.js';
import { TEMPLATES } from '../domain/templates.js';
import { ocrOnce } from './ocr.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('extract');

// Windows' image decoder reads WebP/AVIF only with optional codecs installed: give its OCR a PNG copy of those.
async function ocrReadable(file, ocr) {
  if (process.platform !== 'win32' || /\.(png|jpe?g|bmp|gif|tiff?)$/i.test(file)) return ocr(file);
  const png = path.join(os.tmpdir(), `card-ocr-${process.pid}-${Math.random().toString(36).slice(2)}.png`);
  await sharp(file).png().toFile(png);
  try { return await ocr(png); } finally { fs.rmSync(png, { force: true }); }
}

const W = 2010, H = 2814; // Card Conjurer's standard card size; images are normalized to it
// Normalized layout of the M15 frame (matches Card Conjurer's m15Regular text boxes)
// (the borderless frame uses the same text boxes, only the art window differs)
const LAYOUT = {
  art: { x: 0.0767, y: 0.1129, width: 0.8476, height: 0.4429 },
  borderlessArt: { x: 0, y: 0, width: 1, height: TEMPLATES.borderless.artBounds.height },
  titleBand: [0.03, 0.105], typeBand: [0.54, 0.615], rulesBand: [0.615, 0.935],
  ptBox: { x: 0.74, y: 0.87 },
};

// OCR JSON -> standard px coordinates; give every char an estimated x-center inside its word box
function toLines(raw) {
  return raw.map((l) => {
    const [x, y, w, h] = l.box;
    const line = { text: l.text, conf: l.confidence, x: x * W, y: y * H, w: w * W, h: h * H };
    line.cy = line.y + line.h / 2;
    const runs = [];
    for (const c of l.chars) {
      const last = runs[runs.length - 1];
      if (last && last.key === c.box.join()) last.chars.push(c); else runs.push({ key: c.box.join(), box: c.box, chars: [c] });
    }
    line.chars = runs.flatMap((r) => r.chars.map((c, k) => ({
      i: c.i, c: c.c, cx: (r.box[0] + (r.box[2] * (k + 0.5)) / r.chars.length) * W,
      x0: (r.box[0] + (r.box[2] * k) / r.chars.length) * W, x1: (r.box[0] + (r.box[2] * (k + 1)) / r.chars.length) * W,
    })));
    return line;
  });
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// Replace / insert detected symbols into an OCR line's text based on x positions.
// Characters under a symbol that OCR misread (digits, odd glyphs, stray single letters) are dropped.
function mergeSymbols(line, symbols) {
  const remove = new Set();
  const inserts = []; // [index, code]
  const isWordChar = (i) => /[A-Za-z]/.test(line.text[i] || '');
  for (const s of symbols) {
    const inside = line.chars.filter((c) => {
      if (Math.abs(c.cx - s.cx) > s.d * 0.55) return false;
      if (!/[A-Za-z\s,.:;!?'"()\/+\-—–]/.test(c.c)) return true; // digit or symbol-ish glyph
      const single = /[A-Za-z]/.test(c.c) && !isWordChar(c.i - 1) && !isWordChar(c.i + 1);
      return single && Math.abs(c.cx - s.cx) < s.d * 0.4; // e.g. {T} read as "r" or "P"
    });
    inside.forEach((c) => remove.add(c.i));
    let code = s.code;
    const digits = inside.map((c) => c.c).join('');
    if (/^\{\d+\}$/.test(code) && /^\d{1,2}$/.test(digits)) code = `{${digits}}`; // trust OCR for the generic number
    let at;
    if (inside.length) at = Math.min(...inside.map((c) => c.i));
    else {
      const after = line.chars.find((c) => c.cx > s.cx && !remove.has(c.i));
      at = after ? after.i : line.text.length;
    }
    inserts.push([at, code]);
  }
  let out = '';
  for (let i = 0; i <= line.text.length; i++) {
    for (const [at, code] of inserts) if (at === i) out += code;
    if (i < line.text.length && !remove.has(i)) out += line.text[i];
  }
  // spacing around symbols: "Ward{2}" -> "Ward {2}", "{3}damage" -> "{3} damage"
  return out.replace(/([A-Za-z0-9.,:])\{/g, '$1 {').replace(/\}([A-Za-z0-9])/g, '} $1').replace(/\}\s+:/g, '}:');
}

// OCR sometimes splits one printed line into fragments (e.g. a lone symbol digit); join fragments on the same row.
function mergeRows(lines) {
  const rows = [];
  for (const l of [...lines].sort((a, b) => a.cy - b.cy)) {
    const row = rows.find((r) => Math.abs(r[0].cy - l.cy) < 0.5 * Math.min(r[0].h, l.h));
    if (row) row.push(l); else rows.push([l]);
  }
  return rows.map((row) => {
    if (row.length === 1) return row[0];
    row.sort((a, b) => a.x - b.x);
    let text = '', chars = [];
    for (const l of row) {
      if (text) text += ' ';
      chars = chars.concat(l.chars.map((c) => ({ ...c, i: c.i + text.length })));
      text += l.text;
    }
    const x = Math.min(...row.map((l) => l.x)), y = Math.min(...row.map((l) => l.y));
    const x1 = Math.max(...row.map((l) => l.x + l.w)), y1 = Math.max(...row.map((l) => l.y + l.h));
    return { text, chars, conf: Math.min(...row.map((l) => l.conf)), x, y, w: x1 - x, h: y1 - y, cy: (y + y1) / 2 };
  }).sort((a, b) => a.y - b.y);
}

// Detect Card Conjurer's flavor-text divider bar in the vertical gap [y0, y1]:
// a row that is darker than the gap's background across most of its width (text descenders are sparse).
function hasDivider(img, y0, y1) {
  const xa = Math.round(0.25 * W), xb = Math.round(0.75 * W);
  const lum = (x, y) => { const i = (y * W + x) * img.channels; return (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3; };
  const ys = []; for (let y = Math.round(y0); y < Math.round(y1); y++) ys.push(y);
  if (ys.length < 5) return false;
  const base = median(ys.flatMap((y) => { const v = []; for (let x = xa; x < xb; x += 8) v.push(lum(x, y)); return v; }));
  return ys.some((y) => {
    let dark = 0, n = 0;
    for (let x = xa; x < xb; x += 2) { n++; if (base - lum(x, y) > 12) dark++; }
    return dark / n > 0.8;
  });
}

// Frame template of the source card: a regular frame has a uniform (black/white/silver) border along
// both side edges next to the art, with the colored frame starting sharply just inside it. On borderless
// cards the art runs to the edge (dark, smooth art alone can look like a border, hence the second check).
function detectTemplate(img) {
  const strip = (x0, x1) => {
    const v = [];
    for (let y = Math.round(0.15 * H); y < 0.55 * H; y += 4) for (let x = Math.round(x0 * W); x < x1 * W; x += 2) {
      const i = (y * W + x) * img.channels; v.push((img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3);
    }
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    return { mean, sd: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) };
  };
  const bordered = (edge, inner) => edge.sd < 10 && (inner.sd > 25 || Math.abs(inner.mean - edge.mean) > 30);
  return bordered(strip(0.008, 0.028), strip(0.03, 0.06)) && bordered(strip(0.972, 0.992), strip(0.94, 0.97)) ? 'regular' : 'borderless';
}

// Collector footer below the text box. Modern layout, left side:
//   line 1: rarity + collector number (+ a note), e.g. "R 0123", "123/250 R", "2026 R * CUSTOM CARD"
//   line 2: set code • language, brush icon, artist, e.g. "MTGCS • EN ￮ JJ"
// The right side ("™ & © 2026 …" or a site name) is only used for the year.
function parseFooter(footLines) {
  const footer = {};
  const all = footLines.map((l) => l.text).join(' ');
  const year = all.match(/\b(19[89]\d|20\d\d)\b/);
  if (year) footer.year = year[1];
  const left = footLines.filter((l) => l.x < 0.5 * W).sort((a, b) => a.y - b.y);
  let artistConf = 1;
  for (const l of left) {
    const m = l.text.match(/^([A-Z0-9]{2,6})\s*[•·*.]\s*([A-Z]{2})\b\s*(.*)$/);
    if (m && !footer.set) {
      footer.set = m[1]; footer.language = m[2];
      // OCR reads the brush icon as a bullet, bracket or similar; the artist follows it
      const artist = m[3].replace(/^[^A-Za-z0-9À-ž]+/, '').trim();
      if (artist) { footer.artist = artist; artistConf = l.conf; }
      continue;
    }
    const illus = l.text.match(/^Illus(?:trated by|\.)\s*(.+)$/i);
    if (illus) { footer.artist = illus[1].trim(); artistConf = l.conf; continue; }
    const note = [];
    for (const tok of l.text.split(/\s+/)) {
      if (tok === footer.year) continue;
      if (!footer.rarity && /^[CURMSLPT]$/.test(tok)) footer.rarity = tok;
      else if (!footer.number && /^\d{1,4}(\/\d{1,4})?$/.test(tok)) footer.number = tok;
      else if (!/^[*•·]$/.test(tok)) note.push(tok);
    }
    if (note.length) footer.note = [footer.note, note.join(' ')].filter(Boolean).join(' ');
  }
  return { footer, artistConf };
}

function cleanText(s) {
  return s.replace(/\s+/g, ' ').replace(/\}\s+\{/g, '}{')
    .replace(/(^|\s)[-–] (\d+\/[-+]\d+)/g, '$1-$2') // OCR splits a minus off a stat change: "gets - 2/-2" -> "gets -2/-2"
    .replace(/ -{1,2} /g, ' — ').replace(/^-{1,2} /, '— ').replace(/([.!?,])\s+"$/, '$1"').replace(/\s+([,.:;)])/g, '$1').replace(/\(\s+/g, '(').trim();
}

// ---------- per card ----------
export async function extractCard(file, { outDir, cropsDir, debug = false, ocr = ocrOnce } = {}) {
  const prof = {};
  let tp = performance.now();
  const lap = (name) => { const now = performance.now(); prof[name] = (prof[name] || 0) + now - tp; tp = now; };
  const warnings = [];
  const meta = await sharp(file).metadata();
  const ratio = meta.width / meta.height;
  if (Math.abs(ratio / (W / H) - 1) > 0.04) warnings.push(`aspect ratio ${ratio.toFixed(3)} differs from a card (${(W / H).toFixed(3)}); layout may be off`);
  const { data, info } = await sharp(file).rotate().resize(W, H, { fit: 'fill' }).flatten({ background: '#000' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const img = { data, width: info.width, height: info.height, channels: info.channels };
  lap('decode');
  const lines = toLines(await ocrReadable(file, ocr));
  lap('ocr');
  const inBand = (l, [a, b]) => l.cy > a * H && l.cy < b * H;

  // name
  const titleLines = lines.filter((l) => inBand(l, LAYOUT.titleBand));
  const titleLine = titleLines.filter((l) => l.x < 0.5 * W).sort((a, b) => b.w - a.w)[0];
  const name = titleLine ? cleanText(titleLine.text) : '';
  if (!titleLine) warnings.push('name not found');

  // mana cost (symbols right of the name, on the title line)
  const titleCy = titleLine ? titleLine.cy : 0.081 * H;
  const titleH = titleLine ? titleLine.h : 0.038 * H;
  const manaX0 = titleLine ? titleLine.x + titleLine.w + 0.01 * W : 0.45 * W;
  const manaSyms = await findSymbols(img, { cy: titleCy, xRanges: [[manaX0, 0.95 * W]], dRange: [titleH * 0.7, titleH * 1.05], threshold: 0.8, steps: 4, preContrast: 12, debug });
  lap('mana');
  if (debug) log.debug('mana ' + manaSyms.map((s) => `${s.code}:${s.score.toFixed(2)}@${Math.round(s.d)} c=${s.contrast.toFixed(0)}`).join(' '));
  const digitLine = { text: '', chars: titleLines.filter((l) => l !== titleLine).flatMap((l) => l.chars) };
  const mana = manaSyms.map((s) => {
    const digits = digitLine.chars.filter((c) => Math.abs(c.cx - s.cx) < s.d * 0.55 && /\d/.test(c.c)).map((c) => c.c).join('');
    return /^\{\d+\}$/.test(s.code) && /^\d{1,2}$/.test(digits) ? `{${digits}}` : s.code;
  }).join('');

  // type line
  const typeLine = lines.filter((l) => inBand(l, LAYOUT.typeBand)).sort((a, b) => b.w - a.w)[0];
  const type = typeLine ? cleanText(typeLine.text).replace(/\s[-–—]+\s/, ' — ') : '';
  if (!typeLine) warnings.push('type line not found');
  if (!mana && !/\bland\b/i.test(type)) warnings.push('no mana cost detected');

  // power / toughness
  const ptLine = lines.find((l) => l.cy > LAYOUT.ptBox.y * H && l.x > LAYOUT.ptBox.x * W && /^[\dX*+\-]+\s*\/\s*[\dX*+\-]+$/.test(l.text.trim()));
  const pt = ptLine ? ptLine.text.replace(/\s/g, '') : '';
  if (/creature/i.test(type) && !pt) warnings.push('creature without P/T');

  // rules + flavor
  const rulesLines = mergeRows(lines.filter((l) => inBand(l, LAYOUT.rulesBand) && l !== ptLine && !(l.x > LAYOUT.ptBox.x * W && l.cy > LAYOUT.ptBox.y * H)));
  const medH = median(rulesLines.map((l) => l.h));
  const texts = [];
  for (const l of rulesLines) {
    // search for inline symbols wherever there is no ordinary word
    const words = [...l.text.matchAll(/[A-Za-z]{2,}/g)].filter((m) => !/^[Xx]$/.test(m[0]));
    const blocked = words.map((m) => {
      const cs = l.chars.filter((c) => c.i >= m.index && c.i < m.index + m[0].length);
      return cs.length ? [Math.min(...cs.map((c) => c.x0)), Math.max(...cs.map((c) => c.x1))] : null;
    }).filter(Boolean).sort((a, b) => a[0] - b[0]);
    const xRanges = []; let cur = Math.max(0.07 * W, l.x - medH * 1.5);
    for (const [a, b] of blocked) { if (a > cur) xRanges.push([cur, a]); cur = Math.max(cur, b); }
    xRanges.push([cur, 0.93 * W]); // OCR skips symbols, so a line's box can end before trailing symbols
    const syms = await findSymbols(img, { cy: l.cy, xRanges, dRange: [medH * 0.62, medH * 0.9], threshold: 0.8, steps: 4, minContrast: 25, debug });
    texts.push(syms.length ? mergeSymbols(l, syms) : l.text);
    if (debug && syms.length) log.debug(`symbols ${l.text} → ` + syms.map((s) => `${s.code}:${s.score.toFixed(2)}@${Math.round(s.d)} c=${s.contrast.toFixed(0)}`).join(' '));
  }
  lap('rulesSymbols');
  // Paragraphs: wrapped lines sit ~1 line-height apart, new abilities get extra spacing.
  // Line-center pitch alone is noisy, so text cues decide first and spacing breaks ties.
  const pitches = rulesLines.slice(1).map((l, k) => l.cy - rulesLines[k].cy);
  const refPitch = Math.min(medH, ...pitches);
  if (debug) log.debug(`pitches ${pitches.map((p) => p.toFixed(0)).join(' ')} ref ${refPitch.toFixed(0)}`);
  const KEYWORD_ITEM = String.raw`[A-Z][a-z]+(?: [a-z]+)?(?: \{[^}]+\}| \d+)?`;
  const keywordLine = new RegExp(`^${KEYWORD_ITEM}(?:, ${KEYWORD_ITEM})*$`); // "First strike, Flying", "Ward {2}"
  // Flavor text is set in italics. Measure the slant of the start of each line (up to an em dash,
  // otherwise the first few words), since quotes are often followed by an upright attribution.
  const ITALIC = 0.12; // shear; upright text measures ~0, italic ~0.25
  const slantOf = (l, from, to) => {
    const cs = l.chars.filter((c) => c.i >= from && c.i < to);
    return cs.length < 2 ? 0 : textSlant(img, Math.min(...cs.map((c) => c.x0)), Math.max(...cs.map((c) => c.x1)), l.y, l.y + l.h);
  };
  const styles = rulesLines.map((l, k) => {
    const t = l.text, dash = t.search(/\s[—–]|\s--?\s/);
    const hasDash = dash > 0 && dash < 0.6 * t.length;
    let end = t.length;
    if (hasDash) end = dash;
    else for (const m of t.matchAll(/\S+/g)) { end = m.index + m[0].length; if (end >= 14) break; }
    const paren = t.indexOf('(');
    if (paren > 0 && paren < end) end = paren; // "Menace (reminder…)": only the upright keyword counts
    const lead = slantOf(l, 0, end);
    const after = hasDash ? slantOf(l, dash + 2, dash + 26) : null;
    const leadText = t.slice(0, end).trim();
    // reminder text: starts with "(" or continues an unclosed "(" from the previous line
    const before = k > 0 ? rulesLines[k - 1].text : '';
    const reminder = /^\(/.test(leadText) || (before.split('(').length > before.split(')').length);
    // "Landfall — Whenever…": short italic ability word followed by upright rules text
    const abilityWord = hasDash && !/^["“']/.test(leadText) && leadText.split(/\s+/).length <= 3 && after !== null && after < ITALIC;
    const italic = lead >= ITALIC;
    return { italic, lead, after, flavorStart: italic && !reminder && !abilityWord };
  });
  lap('slant');
  if (debug) rulesLines.forEach((l, k) => log.debug(`slant ${styles[k].lead.toFixed(2)}${styles[k].after !== null ? `/${styles[k].after.toFixed(2)}` : ''} ${styles[k].flavorStart ? 'FLAVOR' : '      '} ${l.text}`));

  const paras = []; // arrays of line indices
  let dividerPara = -1;
  rulesLines.forEach((l, k) => {
    if (k === 0) { paras.push([0]); return; }
    const prev = rulesLines[k - 1];
    const prevText = cleanText(texts[k - 1]), text = cleanText(texts[k]);
    let brk;
    if (dividerPara < 0 && hasDivider(img, prev.y + prev.h, l.y)) { dividerPara = paras.length; brk = true; }
    else if (pitches[k - 1] > 1.6 * refPitch) brk = true;                                        // clear gap (wrapped lines never have one)
    else if (styles[k].flavorStart && !styles[k - 1].italic) brk = true;                         // italic text begins
    else if (/^[a-z]/.test(text)) brk = false;                                                   // continuation
    else if (/[.)"”!?]$/.test(prevText) || keywordLine.test(prevText)) brk = true;               // previous ability ended
    else brk = pitches[k - 1] > 1.2 * refPitch;                                                  // ambiguous: use spacing
    if (brk) paras.push([k]); else paras[paras.length - 1].push(k);
  });
  // Flavor = trailing paragraphs starting in italics (plus attribution lines starting with a dash),
  // or everything after Card Conjurer's flavor divider bar.
  let flavorStart = -1;
  for (let p = paras.length - 1; p >= 0; p--) {
    const k = paras[p][0];
    if (styles[k].flavorStart) flavorStart = p;
    else if (!/^[—–-]/.test(cleanText(texts[k]))) break;
  }
  if (dividerPara >= 0 && (flavorStart < 0 || dividerPara < flavorStart)) flavorStart = dividerPara;
  const joined = paras.map((p) => cleanText(p.map((k) => texts[k]).join(' ')));
  const oracle = (flavorStart < 0 ? joined : joined.slice(0, flavorStart)).join('\n');
  const flavor = flavorStart < 0 ? '' : joined.slice(flavorStart).join('\n');
  const rules = oracle + (flavor ? `{flavor}${flavor}` : '');

  // collector footer
  const { footer, artistConf } = parseFooter(lines.filter((l) => l.cy > 0.93 * H && l !== ptLine));
  if (footer.artist && artistConf < 0.8) warnings.push(`footer artist "${footer.artist}" may be misread`);

  lap('layout');
  const lowConf = [titleLine, typeLine, ...rulesLines].filter((l) => l && l.conf < 0.5).map((l) => l.text);
  if (lowConf.length) warnings.push(`low OCR confidence: ${lowConf.join(' | ')}`);

  // art crop from the original (full-resolution) image
  fs.mkdirSync(cropsDir, { recursive: true });
  const stem = path.basename(file, path.extname(file));
  const artCrop = path.join(cropsDir, `${stem}.png`);
  const template = detectTemplate(img);
  const a = template === 'borderless' ? LAYOUT.borderlessArt : LAYOUT.art;
  await sharp(file).rotate().extract({
    left: Math.round(a.x * meta.width), top: Math.round(a.y * meta.height),
    width: Math.round(a.width * meta.width), height: Math.round(a.height * meta.height),
  }).png().toFile(artCrop);
  lap('crop');

  return {
    source: path.relative(outDir, file),
    template,
    name, mana, type, oracle, flavor, rules, pt,
    footer,
    artCrop: path.relative(outDir, artCrop),
    sourceSize: [meta.width, meta.height],
    warnings,
    prof,
  };
}

