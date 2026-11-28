// Extract card text (name, mana cost, type, rules, flavor, P/T) from M15-style card images
// and crop out their art. Writes a results JSON that render.mjs can consume.
//
// Usage: node extract.mjs <imagesDir|image...> [--out results.json] [--crops <dir>] [--jobs N] [--debug] [--profile]
// Cards are processed in parallel worker threads (default: CPU cores - 2); --jobs 1 runs in-process.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { extractCard } from './lib/extract-card.mjs';
import { OCR_BIN, ocrServer } from './lib/ocr.mjs';
import { mapLimit } from './lib/pool.mjs';

const IMAGE_EXT = /\.(png|jpe?g|webp|tiff?|bmp|heic)$/i;

// ---------- args ----------
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const outFile = path.resolve(opt('--out', 'results.json'));
const cropsDir = path.resolve(opt('--crops', path.join(path.dirname(outFile), 'art-crops')));
const debug = flag('--debug');
const profile = flag('--profile');
const jobs = Math.max(1, parseInt(opt('--jobs', String(Math.max(1, os.cpus().length - 2))), 10));
if (!args.length) { console.error('Usage: node extract.mjs <imagesDir|image...> [--out results.json] [--crops dir] [--jobs N] [--debug] [--profile]'); process.exit(1); }
if (!fs.existsSync(OCR_BIN)) {
  console.error(`OCR helper missing. Build it with:\n  npm run build:ocr`);
  process.exit(1);
}
const inputs = args.flatMap((a) => fs.statSync(a).isDirectory()
  ? fs.readdirSync(a).filter((f) => IMAGE_EXT.test(f)).sort().map((f) => path.join(a, f))
  : [a]);

const fmtProf = (p) => Object.entries(p).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ');
const opts = { outDir: path.dirname(outFile), cropsDir, debug };
const nJobs = Math.min(jobs, inputs.length || 1);

// extractor: in-process for one job, otherwise a pool of worker threads (each with its own OCR server)
let extractOne, shutdown;
if (nJobs === 1) {
  const ocr = ocrServer();
  extractOne = (file) => extractCard(file, { ...opts, ocr });
  shutdown = () => ocr.close();
} else {
  const workers = Array.from({ length: nJobs }, () => new Worker(new URL('./lib/extract-worker.mjs', import.meta.url)));
  const idle = [...workers], waiting = [];
  let nextId = 0;
  extractOne = async (file) => {
    const w = idle.pop() || await new Promise((r) => waiting.push(r));
    try {
      return await new Promise((resolve, reject) => {
        const id = nextId++;
        const onMsg = (m) => { if (m.id !== id) return; w.off('message', onMsg); m.error ? reject(new Error(m.error)) : resolve(m.result); };
        w.on('message', onMsg);
        w.postMessage({ id, file, opts });
      });
    } finally { const next = waiting.shift(); if (next) next(w); else idle.push(w); }
  };
  shutdown = () => workers.forEach((w) => w.postMessage({ id: 'close' }));
}

const t0 = performance.now();
const totals = {};
const results = await mapLimit(inputs, nJobs, async (file) => {
  const t1 = performance.now();
  try {
    const { prof, ...r } = await extractOne(file);
    for (const [k, v] of Object.entries(prof)) totals[k] = (totals[k] || 0) + v;
    console.log(`${r.warnings.length ? '⚠' : '✓'} ${path.basename(file)} → ${r.name} ${r.mana} | ${r.type} | ${r.pt} [${r.template}] (${Math.round(performance.now() - t1)}ms)`);
    if (profile) console.log(`    ${fmtProf(prof)}`);
    r.warnings.forEach((w) => console.log(`    ${w}`));
    return r;
  } catch (e) {
    console.error(`✗ ${path.basename(file)}: ${e.message}`);
    return { source: path.relative(path.dirname(outFile), file), error: e.message };
  }
});
shutdown();
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
const wall = performance.now() - t0;
console.log(`\nWrote ${results.length} cards to ${outFile} in ${(wall / 1000).toFixed(1)}s (${Math.round(wall / Math.max(1, inputs.length))}ms/card, ${nJobs} job(s))`);
if (profile) console.log(`Phase totals (ms, summed over cards): ${fmtProf(totals)}`);
