// A built-in renderer worker: draws cards (draw-card.js) and encodes them, off the main thread. Messages:
//   in:  {id, card, opts}  (the Renderer contract's render arguments)
//   out: {ready: true} once the card pack is open; then per card {id, png, pixels, result} or {id, error}
//        png: the PNG bytes; pixels: the same image as raw RGBA (not premultiplied); result: the layout's decisions
import { parentPort, workerData } from 'node:worker_threads';
import { setTextRenderer, PngFilter } from '@napi-rs/canvas';
import { CARD_SIZE } from '../../domain/templates.js';

// Text is drawn the same way on every OS (FreeType, registered fonts only): layout facts and pixels don't depend on
// the machine. Before any canvas exists.
setTextRenderer('portable');
const { openAssets } = await import('./assets.js');
const { drawCard } = await import('./draw-card.js');

const assets = openAssets(workerData.pack);
const [W, H] = CARD_SIZE;

parentPort.on('message', async ({ id, card, opts }) => {
  try {
    const t0 = performance.now();
    const r = drawCard(assets, card, opts);
    let t = performance.now();
    const png = await r.canvas.encode('png', { compressionLevel: workerData.png.level, filters: PngFilter[workerData.png.filter] });
    r.prof.encode = Math.round(performance.now() - t); // includes rasterizing what was drawn
    t = performance.now();
    const pixels = r.canvas.getContext('2d').getImageData(0, 0, W, H).data;
    // copies the message can hand over without copying again (canvas memory can't be transferred)
    const pngBytes = new Uint8Array(png), pixelBytes = new Uint8Array(pixels);
    r.prof.pixels = Math.round(performance.now() - t);
    r.prof.total = Math.round(performance.now() - t0);
    const result = { nameFit: r.nameFit, ptAvoided: r.ptAvoided, tokenText: r.tokenText, textDropped: r.textDropped, layoutFacts: r.layoutFacts, prof: r.prof };
    parentPort.postMessage({ id, png: pngBytes, pixels: pixelBytes, result }, [pngBytes.buffer, pixelBytes.buffer]);
  } catch (e) {
    parentPort.postMessage({ id, error: { message: e.message, stack: e.stack } });
  }
});
parentPort.postMessage({ ready: true });
