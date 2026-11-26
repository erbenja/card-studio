// Extract card text (name, mana cost, type, rules, flavor, P/T) from M15-style card images
// and crop out their art. Writes a results JSON that render.mjs can consume.
//
// Usage: node extract.mjs <imagesDir|image...> [--out results.json] [--crops <dir>] [--debug]
import sharp from 'sharp';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findSymbols } from './lib/symbols.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OCR_BIN = path.join(here, 'bin/ocr');
const W = 2010, H = 2814; // Card Conjurer's standard card size; images are normalized to it
// Normalized layout of the M15 frame (matches Card Conjurer's m15Regular text boxes)
const LAYOUT = {
  art: { x: 0.0767, y: 0.1129, width: 0.8476, height: 0.4429 },
  titleBand: [0.03, 0.105], typeBand: [0.54, 0.615], rulesBand: [0.615, 0.935],
  ptBox: { x: 0.74, y: 0.87 },
};
const IMAGE_EXT = /\.(png|jpe?g|webp|tiff?|bmp|heic)$/i;

// ---------- args ----------
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const outFile = path.resolve(opt('--out', 'results.json'));
const cropsDir = path.resolve(opt('--crops', path.join(path.dirname(outFile), 'art-crops')));
const debug = flag('--debug');
if (!args.length) { console.error('Usage: node extract.mjs <imagesDir|image...> [--out results.json] [--crops dir] [--debug]'); process.exit(1); }
if (!fs.existsSync(OCR_BIN)) {
  console.error(`OCR helper missing. Build it with:\n  swiftc -O ${path.join(here, 'tools/ocr.swift')} -o ${OCR_BIN}`);
  process.exit(1);
}
const inputs = args.flatMap((a) => fs.statSync(a).isDirectory()
  ? fs.readdirSync(a).filter((f) => IMAGE_EXT.test(f)).sort().map((f) => path.join(a, f))
  : [a]);

// ---------- helpers ----------
const run = promisify(execFile);
async function ocr(file) {
  const { stdout } = await run(OCR_BIN, [file], { maxBuffer: 64 << 20 });
  // to standard px coordinates; give every char an estimated x-center inside its word box
  return JSON.parse(stdout).map((l) => {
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

function cleanText(s) {
  return s.replace(/\s+/g, ' ').replace(/\}\s+\{/g, '}{').replace(/([.!?,])\s+"$/, '$1"').replace(/\s+([,.:;)])/g, '$1').replace(/\(\s+/g, '(').trim();
}

// ---------- per card ----------
async function extract(file) {
  const warnings = [];
  const meta = await sharp(file).metadata();
  const ratio = meta.width / meta.height;
  if (Math.abs(ratio / (W / H) - 1) > 0.04) warnings.push(`aspect ratio ${ratio.toFixed(3)} differs from a card (${(W / H).toFixed(3)}); layout may be off`);
  const { data, info } = await sharp(file).rotate().resize(W, H, { fit: 'fill' }).flatten({ background: '#000' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const img = { data, width: info.width, height: info.height, channels: info.channels };
  const lines = await ocr(file);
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
  const manaSyms = await findSymbols(img, { cy: titleCy, xRanges: [[manaX0, 0.95 * W]], dRange: [titleH * 0.7, titleH * 1.05], threshold: 0.8, debug });
  if (debug) console.log('   mana', manaSyms.map((s) => `${s.code}:${s.score.toFixed(2)}@${Math.round(s.d)} c=${s.contrast.toFixed(0)}`).join(' '));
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
    xRanges.push([cur, Math.min(0.93 * W, l.x + l.w + medH * 1.5)]);
    const syms = await findSymbols(img, { cy: l.cy, xRanges, dRange: [medH * 0.62, medH * 0.9], threshold: 0.8, steps: 4, minContrast: 25, debug });
    texts.push(syms.length ? mergeSymbols(l, syms) : l.text);
    if (debug && syms.length) console.log('   symbols', l.text, '→', syms.map((s) => `${s.code}:${s.score.toFixed(2)}@${Math.round(s.d)} c=${s.contrast.toFixed(0)}`).join(' '));
  }
  // Paragraphs: wrapped lines sit ~1 line-height apart, new abilities get extra spacing.
  // Line-center pitch alone is noisy, so text cues decide first and spacing breaks ties.
  const pitches = rulesLines.slice(1).map((l, k) => l.cy - rulesLines[k].cy);
  const refPitch = Math.min(medH, ...pitches);
  if (debug) console.log('   pitches', pitches.map((p) => p.toFixed(0)).join(' '), 'ref', refPitch.toFixed(0));
  const KEYWORD_ITEM = String.raw`[A-Z][a-z]+(?: [a-z]+)?(?: \{[^}]+\}| \d+)?`;
  const keywordLine = new RegExp(`^${KEYWORD_ITEM}(?:, ${KEYWORD_ITEM})*$`); // "First strike, Flying", "Ward {2}"
  const paras = []; let flavorStart = -1;
  rulesLines.forEach((l, k) => {
    if (k === 0) { paras.push([texts[0]]); return; }
    const prev = rulesLines[k - 1];
    if (flavorStart < 0 && hasDivider(img, prev.y + prev.h, l.y)) { flavorStart = paras.length; paras.push([texts[k]]); return; }
    const prevText = cleanText(texts[k - 1]), text = cleanText(texts[k]);
    let brk;
    if (flavorStart >= 0 || /^[a-z]/.test(text)) brk = false;                        // continuation
    else if (/[.)"”]$/.test(prevText) || keywordLine.test(prevText)) brk = true;      // previous ability ended
    else brk = pitches[k - 1] > 1.2 * refPitch;                                       // ambiguous: use spacing
    if (brk) paras.push([texts[k]]); else paras[paras.length - 1].push(texts[k]);
  });
  const joined = paras.map((p) => cleanText(p.join(' ')));
  const oracle = (flavorStart < 0 ? joined : joined.slice(0, flavorStart)).join('\n');
  const flavor = flavorStart < 0 ? '' : joined.slice(flavorStart).join(' ');
  const rules = oracle + (flavor ? `{flavor}${flavor}` : '');

  const lowConf = [titleLine, typeLine, ...rulesLines].filter((l) => l && l.conf < 0.5).map((l) => l.text);
  if (lowConf.length) warnings.push(`low OCR confidence: ${lowConf.join(' | ')}`);

  // art crop from the original (full-resolution) image
  fs.mkdirSync(cropsDir, { recursive: true });
  const stem = path.basename(file, path.extname(file));
  const artCrop = path.join(cropsDir, `${stem}.png`);
  const a = LAYOUT.art;
  await sharp(file).rotate().extract({
    left: Math.round(a.x * meta.width), top: Math.round(a.y * meta.height),
    width: Math.round(a.width * meta.width), height: Math.round(a.height * meta.height),
  }).png().toFile(artCrop);

  return {
    source: path.relative(path.dirname(outFile), file),
    name, mana, type, oracle, flavor, rules, pt,
    artCrop: path.relative(path.dirname(outFile), artCrop),
    sourceSize: [meta.width, meta.height],
    warnings,
  };
}

const results = [];
for (const file of inputs) {
  const t0 = Date.now();
  try {
    const r = await extract(file);
    results.push(r);
    console.log(`${r.warnings.length ? '⚠' : '✓'} ${path.basename(file)} → ${r.name} ${r.mana} | ${r.type} | ${r.pt} (${Date.now() - t0}ms)`);
    r.warnings.forEach((w) => console.log(`    ${w}`));
  } catch (e) {
    console.error(`✗ ${path.basename(file)}: ${e.message}`);
    results.push({ source: path.relative(path.dirname(outFile), file), error: e.message });
  }
}
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
console.log(`\nWrote ${results.length} cards to ${outFile}`);
