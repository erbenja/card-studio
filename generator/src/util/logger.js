// Logging for the Studio, CLIs and engines.
//
//   const log = createLogger('studio');
//   log.info('saved card', { id, ms });     // 2026-11-28T08:00:00.000Z INFO  studio  saved card id=… ms=12
//   log.child('render').debug('…');         // scope "studio:render"
//
// Settings (environment):
//   LOG_LEVEL=debug|info|warn|error|silent   default info
//   LOG_FORMAT=pretty|json                   json = one object per line {time, level, scope, msg, ...fields}
//   LOG_FILE_LEVEL=debug|info|…              level of the log files (default info), see addLogFile
// CLIs create their logger with { plain: true }: pretty lines are just the message (their output is the report the
// user reads), warnings and errors still go to stderr. LOG_FORMAT=json overrides plain.

import fs from 'node:fs';
import path from 'node:path';

export const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const LABEL = { debug: 'DEBUG', info: 'INFO ', warn: 'WARN ', error: 'ERROR' };

let settings = fromEnv(process.env);
let sink = (level, line) => (level === 'warn' || level === 'error' ? process.stderr : process.stdout).write(line + '\n');

function fromEnv(env) {
  const level = (env.LOG_LEVEL || 'info').toLowerCase();
  return { level: LEVELS[level] ? level : 'info', format: env.LOG_FORMAT === 'json' ? 'json' : 'pretty' };
}

/** Change level / format at runtime (e.g. a CLI --debug flag). */
export function configureLogging({ level, format } = {}) {
  if (level && LEVELS[level]) settings.level = level;
  if (format === 'json' || format === 'pretty') settings.format = format;
}
// Log files: every line also goes to <dir>/studio-YYYY-MM-DD.log (always with time, level and scope, whatever the
// console format), so a desktop app without a terminal still keeps a record to download and analyze.
const files = new Set();
/**
 * Also write log lines to daily files in `dir`, at LOG_FILE_LEVEL (default info). Files older than `keepDays` are
 * deleted. Returns { dir, close() }. Writing is synchronous appends: a crash right after a line still keeps it.
 */
export function addLogFile(dir, { keepDays = 14, level = (process.env.LOG_FILE_LEVEL || 'info').toLowerCase() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const cutoff = Date.now() - keepDays * 86400e3;
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^studio-(\d{4}-\d{2}-\d{2})\.log$/);
    if (m && Date.parse(m[1]) < cutoff) fs.rmSync(path.join(dir, f), { force: true });
  }
  const file = { dir, level: LEVELS[level] ? level : 'info', broken: false };
  files.add(file);
  return { dir, close: () => files.delete(file) };
}
function writeFiles(level, line) {
  for (const f of files) {
    if (f.broken || LEVELS[level] < LEVELS[f.level]) continue;
    try { fs.appendFileSync(path.join(f.dir, `studio-${line.slice(0, 10)}.log`), line + '\n'); }
    catch (e) { f.broken = true; process.stderr.write(`log file not writable (${e.message}); file logging stopped\n`); }
  }
}

/** Replace where lines go (tests); returns the previous sink. */
export function setLogSink(fn) { const prev = sink; sink = fn; return prev; }

const fmtValue = (v) => {
  if (v instanceof Error) return JSON.stringify(v.message);
  if (typeof v === 'string') return /[\s"=]/.test(v) ? JSON.stringify(v) : v;
  return JSON.stringify(v);
};

export function createLogger(scope = '', { plain = false } = {}) {
  const enabled = (level) => LEVELS[level] >= LEVELS[settings.level] || [...files].some((f) => LEVELS[level] >= LEVELS[f.level]);
  const write = (level, msg, fields) => {
    if (!enabled(level)) return;
    if (fields instanceof Error) fields = { error: fields.message };
    const time = new Date().toISOString();
    const extra = fields ? Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${fmtValue(v)}`).join(' ') : '';
    const text = extra ? `${msg} ${extra}` : String(msg);
    if (files.size) writeFiles(level, `${time} ${LABEL[level]} ${scope ? `${scope}  ` : ''}${text}`);
    if (LEVELS[level] < LEVELS[settings.level]) return; // only the files want this level
    if (settings.format === 'json') {
      return sink(level, JSON.stringify({ time, level, ...(scope && { scope }), msg: String(msg), ...fields }));
    }
    sink(level, plain ? text : `${time} ${LABEL[level]} ${scope ? `${scope}  ` : ''}${text}`);
  };
  return {
    debug: (msg, fields) => write('debug', msg, fields),
    info: (msg, fields) => write('info', msg, fields),
    warn: (msg, fields) => write('warn', msg, fields),
    error: (msg, fields) => write('error', msg, fields),
    /** True when `level` would be written (skip building expensive debug messages). */
    enabled,
    child: (sub, opts = {}) => createLogger(scope ? `${scope}:${sub}` : sub, { plain, ...opts }),
  };
}
