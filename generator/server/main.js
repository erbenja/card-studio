// Card Studio: local web UI for creating cards, extracting uploaded card images and re-rendering them.
// Usage: node server/main.js [--port 4300] [--jobs 2] [--store sqlite|files] [--workspace dir]   → http://127.0.0.1:4300
//
// Composition root: config → engines → store → services → endpoints. Everything stays on this machine.
import http from 'node:http';
import fs from 'node:fs';
import { loadConfig } from '../src/config.js';
import { createStore } from '../src/data/index.js';
import { createServices } from '../src/services/index.js';
import { openCardConjurer, CC_ROOT } from '../src/engines/cardconjurer.js';
import { ocrServer, OCR_BIN } from '../src/engines/ocr.js';
import { createRouter } from './router.js';
import endpoints from './endpoints/index.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('studio');

const config = loadConfig();
for (const d of Object.values(config.dirs)) fs.mkdirSync(d, { recursive: true });
const store = await createStore(config, config.store, { importFiles: true });

log.info('starting Card Conjurer', { renderers: config.jobs });
const engine = await openCardConjurer({ jobs: config.jobs });
const ocr = fs.existsSync(OCR_BIN) ? ocrServer() : null;
const services = createServices({ config, store, engine, ocr, ccRoot: CC_ROOT });

const server = http.createServer(createRouter(endpoints, services));
server.listen(config.port, '127.0.0.1', () => log.info(`Card Studio running at http://127.0.0.1:${config.port}`,
  { renderers: engine.jobs, ocr: ocr ? 'on' : 'off', store: store.backend, workspace: config.workspace }));

const shutdown = async () => { log.info('shutting down'); server.close(); ocr?.close(); await engine.close(); store.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
