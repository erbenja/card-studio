// Log files for a running Studio (browser or desktop): every log line also goes to <workspace>/logs, and crashes are
// recorded with their stack before the process goes down (the desktop app has no terminal to show them).
import { addLogFile, createLogger } from './logger.js';

/** Start file logging into `dir`; returns { dir, close() }. */
export function startLogFiles(dir) {
  const files = addLogFile(dir);
  const log = createLogger('crash');
  // the monitor only observes: Node (or Electron) still handles the error as before (exit or error dialog)
  process.on('uncaughtExceptionMonitor', (err, origin) => log.error(origin === 'unhandledRejection' ? 'unhandled promise rejection' : 'uncaught exception',
    { error: err?.message ?? String(err), stack: err?.stack }));
  return files;
}
