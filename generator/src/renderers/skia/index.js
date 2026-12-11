// The built-in renderer: draws cards in Node with a Skia canvas (@napi-rs/canvas), from the card pack only: no browser,
// no HTTP server. Opened through the Renderer seam (src/renderers/index.js), never directly. Cards are drawn in
// worker threads (worker.js), one card at a time per worker; jobs is the number of workers and the main thread never
// draws. A worker that dies is replaced, and the card it was drawing fails.
import { Worker } from 'node:worker_threads';
import { CARD_PACK } from '../../config.js';
import { TEMPLATES, CARD_SIZE } from '../../domain/templates.js';
import { SKIA_TEMPLATES } from './frame-versions.js';
import { createLogger } from '../../util/logger.js';

const log = createLogger('skia');
const WORKER = new URL('./worker.js', import.meta.url);
/**
 * How the PNGs are compressed: zlib level and row filter. Measured on a gold legendary card (2010×2814): level 1 with
 * the Paeth filter takes 86 ms for 3.4 MB; libpng's default filter choice gives the same size in twice the time, the
 * default level (6) 2.8 MB in 650–750 ms, no filter 4.4 MB in about the same time as Paeth.
 */
export const PNG = { level: 1, filter: 'Paeth' };
/** Renders slower than this are logged with their per-phase times. */
const SLOW_RENDER_MS = 700;

/**
 * Open the built-in renderer: jobs workers, each with the card pack open. Returns the Renderer contract
 * (src/renderers/index.js): { render(card, opts), close(), jobs }. The PNG Buffer render returns also carries
 * pixels: {data (RGBA, not premultiplied), width, height}, the same image raw, to make thumbnails from without
 * decoding the PNG.
 */
export async function openSkia({ jobs = 1, pack = CARD_PACK } = {}) {
  const workers = [];
  const idle = [], waiting = [];
  let closed = false;

  function spawn() {
    const w = new Worker(WORKER, { workerData: { pack, png: PNG } });
    const slot = { w, job: null };
    slot.ready = new Promise((resolve, reject) => {
      w.on('message', (m) => {
        if (m.ready) { resolve(); return; }
        const job = slot.job;
        if (!job || job.id !== m.id) return;
        slot.job = null;
        if (m.error) job.reject(Object.assign(new Error(m.error.message), { stack: m.error.stack }));
        else job.resolve(m);
      });
      w.on('error', (e) => { reject(e); slot.job?.reject(e); slot.job = null; });
      w.on('exit', (code) => {
        reject(new Error(`card renderer worker exited (${code}) before it was ready`));
        const job = slot.job; slot.job = null;
        if (closed) return;
        job?.reject(new Error(`card renderer worker stopped (${code})`));
        log.warn('card renderer worker stopped; starting a new one', { code });
        const i = workers.indexOf(slot);
        const next = spawn();
        workers[i] = next;
        const k = idle.indexOf(slot);
        if (k >= 0) idle.splice(k, 1);
        next.ready.then(() => release(next), (e) => log.error('card renderer worker failed to start', { error: e.message }));
      });
    });
    return slot;
  }
  function release(slot) { const next = waiting.shift(); if (next) next(slot); else idle.push(slot); }

  for (let i = 0; i < Math.max(1, jobs); i++) workers.push(spawn());
  try { await Promise.all(workers.map((s) => s.ready)); } catch (e) { closed = true; await Promise.all(workers.map((s) => s.w.terminate())); throw e; }
  idle.push(...workers);

  let seq = 0;
  async function render(card, opts = {}) {
    if (closed) throw new Error('the card renderer is closed');
    const template = opts.template || 'regular';
    if (!TEMPLATES[template]) throw new Error(`unknown template "${template}" (available: ${Object.keys(TEMPLATES).join(', ')})`);
    if (!SKIA_TEMPLATES.includes(template)) throw new Error(`the built-in renderer can't draw the "${template}" template yet (it draws: ${SKIA_TEMPLATES.join(', ')}); choose Card Conjurer with CARD_RENDERER=cardconjurer`);
    const t0 = performance.now();
    const slot = idle.pop() || await new Promise((r) => waiting.push(r));
    if (!slot) throw new Error('the card renderer is closed');
    let m;
    try {
      m = await new Promise((resolve, reject) => {
        slot.job = { id: ++seq, resolve, reject };
        slot.w.postMessage({ id: slot.job.id, card, opts: { ...opts, template } });
      });
    } finally { if (workers.includes(slot)) release(slot); }
    const png = Buffer.from(m.png.buffer, m.png.byteOffset, m.png.byteLength);
    const [width, height] = CARD_SIZE;
    png.pixels = { data: Buffer.from(m.pixels.buffer, m.pixels.byteOffset, m.pixels.byteLength), width, height };
    Object.assign(png, m.result);
    png.prof = { ...m.result.prof, wait: Math.round(performance.now() - t0 - m.result.prof.total) };
    if (png.prof.total > SLOW_RENDER_MS) log.info('slow render (ms per phase)', png.prof);
    return png;
  }

  async function close() {
    closed = true;
    for (const next of waiting.splice(0)) next(null);
    await Promise.all(workers.map((s) => s.w.terminate()));
  }
  return { render, close, jobs: workers.length };
}
