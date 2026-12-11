// Card Studio: local web UI for creating cards, extracting uploaded card images and re-rendering them.
// Usage: node server/main.js [--port 4300] [--jobs 2] [--workspace dir]   → http://127.0.0.1:4300
//
// Composition root for browser use: config → renderer (the CARD_RENDERER switch) + OCR → startStudio. Everything stays on this machine.
// The desktop app (desktop/main.js) starts the same Studio with Electron's renderer instead.
import { loadConfig } from '../src/config.js';
import { openRenderer } from '../src/renderers/index.js';
import { ocrServer, ocrAvailable, ocrEngineName } from '../src/engines/ocr.js';
import { startStudio } from './app.js';
import { createLogger } from '../src/util/logger.js';
import { startLogFiles } from '../src/util/log-files.js';

const log = createLogger('studio');

const config = loadConfig();
startLogFiles(config.dirs.logs);
log.info('starting the card renderer', { renderers: config.jobs });
// the shutdown below closes the renderer itself, so it must not exit the process on Ctrl+C first
const engine = await openRenderer({ jobs: config.jobs, handleSignals: false });
const ocr = ocrAvailable() ? ocrServer() : null;
const studio = await startStudio({ config, engine, ocr });
log.info(`Card Studio running at ${studio.url}`,
  { renderer: engine.name, renderers: engine.jobs, ocr: ocr ? ocrEngineName() : 'off', workspace: config.workspace });

// Ctrl+C under `npm run` delivers SIGINT twice (terminal + npm), so run the shutdown only once.
let stopping = null;
const shutdown = () => (stopping ??= (async () => { log.info('shutting down'); await studio.close(); ocr?.close(); await engine.close(); process.exit(0); })());
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
