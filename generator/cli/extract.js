// Extract card text (name, mana cost, type, rules, flavor, P/T) from M15-style card images
// and crop out their art. Writes a results JSON that render.js can consume.
//
// Usage: node cli/extract.js <imagesDir|image...> [--out results.json] [--crops <dir>] [--jobs N] [--debug] [--profile]
// Cards are processed in parallel worker threads (default: CPU cores - 2); --jobs 1 runs in-process.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createExtractPool } from '../src/engines/extract-pool.js';
import { ocrAvailable } from '../src/engines/ocr.js';
import { mapLimit } from '../src/util/pool.js';
import { createLogger, configureLogging } from '../src/util/logger.js';

const log = createLogger('extract', { plain: true });

const IMAGE_EXT = /\.(png|jpe?g|webp|tiff?|bmp|heic)$/i;

// ---------- args ----------
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const outFile = path.resolve(opt('--out', 'results.json'));
const cropsDir = path.resolve(opt('--crops', path.join(path.dirname(outFile), 'art-crops')));
const debug = flag('--debug');
if (debug) { configureLogging({ level: 'debug' }); process.env.LOG_LEVEL = 'debug'; } // workers read the env
const profile = flag('--profile');
const jobs = Math.max(1, parseInt(opt('--jobs', String(Math.max(1, os.cpus().length - 2))), 10));
if (!args.length) { log.error('Usage: node cli/extract.js <imagesDir|image...> [--out results.json] [--crops dir] [--jobs N] [--debug] [--profile]'); process.exit(1); }
if (!ocrAvailable()) {
  log.error(process.platform === 'darwin' ? `OCR helper missing. Build it with:\n  npm run build:ocr`
    : 'Text extraction needs macOS (Apple Vision) or Windows (built-in OCR). Rendering and generating work on this system.');
  process.exit(1);
}
const inputs = args.flatMap((a) => fs.statSync(a).isDirectory()
  ? fs.readdirSync(a).filter((f) => IMAGE_EXT.test(f)).sort().map((f) => path.join(a, f))
  : [a]);

const fmtProf = (p) => Object.entries(p).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ');
const opts = { outDir: path.dirname(outFile), cropsDir, debug };
const nJobs = Math.min(jobs, inputs.length || 1);

const pool = createExtractPool({ jobs: nJobs, opts });

const t0 = performance.now();
const totals = {};
const results = await mapLimit(inputs, nJobs, async (file) => {
  const t1 = performance.now();
  try {
    const { prof, ...r } = await pool.extract(file);
    for (const [k, v] of Object.entries(prof)) totals[k] = (totals[k] || 0) + v;
    log.info(`${r.warnings.length ? '⚠' : '✓'} ${path.basename(file)} → ${r.name} ${r.mana} | ${r.type} | ${r.pt} [${r.template}] (${Math.round(performance.now() - t1)}ms)`);
    if (profile) log.info(`    ${fmtProf(prof)}`);
    r.warnings.forEach((w) => log.info(`    ${w}`));
    return r;
  } catch (e) {
    log.error(`✗ ${path.basename(file)}: ${e.message}`);
    return { source: path.relative(path.dirname(outFile), file), error: e.message };
  }
});
pool.close();
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
const wall = performance.now() - t0;
log.info(`\nWrote ${results.length} cards to ${outFile} in ${(wall / 1000).toFixed(1)}s (${Math.round(wall / Math.max(1, inputs.length))}ms/card, ${nJobs} job(s))`);
if (profile) log.info(`Phase totals (ms, summed over cards): ${fmtProf(totals)}`);
