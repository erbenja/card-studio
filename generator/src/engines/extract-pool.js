// Runs extractCard on many images: in-process for one job, otherwise a pool of worker threads, each with its own
// long-running OCR server.
import { Worker } from 'node:worker_threads';
import { extractCard } from './extract-card.js';
import { ocrServer } from './ocr.js';

/** @returns {{extract(file): Promise<object>, close(): void}} */
export function createExtractPool({ jobs = 1, opts = {} } = {}) {
  if (jobs <= 1) {
    const ocr = ocrServer();
    return { extract: (file) => extractCard(file, { ...opts, ocr }), close: () => ocr.close() };
  }
  const workers = Array.from({ length: jobs }, () => new Worker(new URL('./extract-worker.js', import.meta.url)));
  const idle = [...workers], waiting = [];
  let nextId = 0;
  return {
    async extract(file) {
      const w = idle.pop() || await new Promise((r) => waiting.push(r));
      try {
        return await new Promise((resolve, reject) => {
          const id = nextId++;
          const onMsg = (m) => { if (m.id !== id) return; w.off('message', onMsg); m.error ? reject(new Error(m.error)) : resolve(m.result); };
          w.on('message', onMsg);
          w.postMessage({ id, file, opts });
        });
      } finally { const next = waiting.shift(); if (next) next(w); else idle.push(w); }
    },
    close: () => workers.forEach((w) => w.postMessage({ id: 'close' })),
  };
}
