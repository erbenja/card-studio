// The Studio as a library: store → services → router → HTTP server on loopback. Used by server/main.js (browser use)
// and desktop/main.js (desktop app); each entrypoint brings its own renderer engine and OCR.
import http from 'node:http';
import fs from 'node:fs';
import { createStore } from '../src/data/index.js';
import { createServices } from '../src/services/index.js';
import { CC_ROOT } from '../src/renderers/cardconjurer/index.js';
import { createRouter } from './router.js';
import endpoints from './endpoints/index.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('studio');

/**
 * Start the Studio. `config` from loadConfig (port 0 = any free port), `engine` from openRenderer, `ocr` from
 * ocrServer() or null. Returns { url, port, store, close() }; close() stops the server and the store, not the
 * engine or OCR (their owner closes them).
 */
export async function startStudio({ config, engine, ocr = null, ccRoot = CC_ROOT }) {
  for (const d of Object.values(config.dirs)) fs.mkdirSync(d, { recursive: true });
  const store = await createStore(config);
  const services = createServices({ config, store, engine, ocr, ccRoot });
  const server = http.createServer(createRouter(endpoints, services));
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(config.port, '127.0.0.1', resolve); });
  } catch (e) { services.dbQuery.close(); store.close(); throw e; }
  const { port } = server.address();
  services.rerender.resumeUnrendered().catch((e) => log.warn('re-render at start failed', { error: e.message })); // not waited for
  return {
    url: `http://127.0.0.1:${port}`, port, store,
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); services.dbQuery.close(); store.close(); }),
  };
}
