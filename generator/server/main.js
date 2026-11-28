// Card Studio: local web UI for creating cards, extracting uploaded card images and re-rendering them.
// Usage: node server/main.js [--port 4300] [--jobs 2] [--store sqlite|files] [--workspace dir]   → http://127.0.0.1:4300
//
// Composition root for browser use: config → Playwright engine + OCR → startStudio. Everything stays on this machine.
// The desktop app (desktop/main.js) starts the same Studio with Electron's renderer instead.
import { loadConfig } from '../src/config.js';
import { openCardConjurer } from '../src/engines/cardconjurer.js';
import { createPlaywrightDriver } from '../src/engines/browsers/playwright.js';
import { ocrServer, ocrAvailable, ocrEngineName } from '../src/engines/ocr.js';
import { startStudio } from './app.js';
import { createLogger } from '../src/util/logger.js';
import { startLogFiles } from '../src/util/log-files.js';

const log = createLogger('studio');

const config = loadConfig();
startLogFiles(config.dirs.logs);
log.info('starting Card Conjurer', { renderers: config.jobs });
// the shutdown below closes Chrome itself, so Playwright must not exit the process on Ctrl+C first
const engine = await openCardConjurer({ jobs: config.jobs, driver: createPlaywrightDriver({ handleSignals: false }) });
const ocr = ocrAvailable() ? ocrServer() : null;
const studio = await startStudio({ config, engine, ocr });
log.info(`Card Studio running at ${studio.url}`,
  { renderers: engine.jobs, ocr: ocr ? ocrEngineName() : 'off', store: studio.store.backend, workspace: config.workspace });

// Ctrl+C under `npm run` delivers SIGINT twice (terminal + npm), so run the shutdown only once.
let stopping = null;
const shutdown = () => (stopping ??= (async () => { log.info('shutting down'); await studio.close(); ocr?.close(); await engine.close(); process.exit(0); })());
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
