// Worker thread for extract.mjs: extracts cards sent by the main thread, with its own OCR server.
import { parentPort } from 'node:worker_threads';
import { extractCard } from './extract-card.mjs';
import { ocrServer } from './ocr.mjs';

const ocr = ocrServer();
parentPort.on('message', async ({ id, file, opts }) => {
  if (id === 'close') { ocr.close(); parentPort.close(); return; }
  try { parentPort.postMessage({ id, result: await extractCard(file, { ...opts, ocr }) }); }
  catch (e) { parentPort.postMessage({ id, error: e.message }); }
});
