// Logging for the Studio, CLIs and engines.
//
//   const log = createLogger('studio');
//   log.info('saved card', { id, ms });     // 2026-11-28T08:00:00.000Z INFO  studio  saved card id=… ms=12
//   log.child('render').debug('…');         // scope "studio:render"
//
// Settings (environment):
//   LOG_LEVEL=debug|info|warn|error|silent   default info
//   LOG_FORMAT=pretty|json                   json = one object per line {time, level, scope, msg, ...fields}
// CLIs create their logger with { plain: true }: pretty lines are just the message (their output is the report the
// user reads), warnings and errors still go to stderr. LOG_FORMAT=json overrides plain.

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
/** Replace where lines go (tests); returns the previous sink. */
export function setLogSink(fn) { const prev = sink; sink = fn; return prev; }

const fmtValue = (v) => {
  if (v instanceof Error) return JSON.stringify(v.message);
  if (typeof v === 'string') return /[\s"=]/.test(v) ? JSON.stringify(v) : v;
  return JSON.stringify(v);
};

export function createLogger(scope = '', { plain = false } = {}) {
  const enabled = (level) => LEVELS[level] >= LEVELS[settings.level];
  const write = (level, msg, fields) => {
    if (!enabled(level)) return;
    if (fields instanceof Error) fields = { error: fields.message };
    if (settings.format === 'json') {
      return sink(level, JSON.stringify({ time: new Date().toISOString(), level, ...(scope && { scope }), msg: String(msg), ...fields }));
    }
    const extra = fields ? Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${fmtValue(v)}`).join(' ') : '';
    const text = extra ? `${msg} ${extra}` : String(msg);
    sink(level, plain ? text : `${new Date().toISOString()} ${LABEL[level]} ${scope ? `${scope}  ` : ''}${text}`);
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
