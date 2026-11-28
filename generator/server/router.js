// Tiny router: endpoints are { method, path, handler }. Paths use ":name" for one segment and a trailing "*" for
// the rest of the path. handler({ req, params, query, services }) returns a value to send (see http.js).
import { send } from './http.js';
import { createLogger } from '../src/util/logger.js';

const log = createLogger('http');

function compile(pattern) {
  const names = [];
  const re = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; })
    .replace(/\*$/, () => { names.push('rest'); return '(.*)'; });
  return { re: new RegExp(`^${re}$`), names };
}

// Only loopback host names: a web page that rebinds its own domain to 127.0.0.1 (DNS rebinding) sends its own Host
// header and is refused, so only this machine's browser windows and the desktop app reach the API.
const LOCAL_HOST = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;

export function createRouter(endpoints, services) {
  const routes = endpoints.map((e) => ({ ...e, ...compile(e.path) }));
  return async function handle(req, res) {
    if (!LOCAL_HOST.test(req.headers.host || '')) return send(res, 403, { error: 'forbidden host' });
    const url = new URL(req.url, 'http://localhost');
    const t0 = performance.now();
    res.on('finish', () => log.debug(`${req.method} ${url.pathname}`, { status: res.statusCode, ms: Math.round(performance.now() - t0) }));
    try {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
        return send(res, 200, await r.handler({ req, params, query: url.searchParams, services }));
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      if (!e.status || e.status >= 500) log.error(`${req.method} ${req.url} failed`, { error: e.message, stack: e.stack }); // the stack goes to the log files for analysis
      else log.debug(`${req.method} ${req.url} rejected`, { status: e.status, error: e.message });
      if (!res.headersSent) send(res, e.status || 500, { error: e.message }); else res.end();
    }
  };
}
