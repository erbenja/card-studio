import os from 'node:os';

/** Run fn(item, index) for all items with at most `limit` running at once; results keep input order. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; results[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

/** Default number of parallel Chrome renderers (each is multi-threaded itself, so leave headroom). */
export const defaultRenderJobs = () => Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
