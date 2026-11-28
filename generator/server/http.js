// HTTP plumbing shared by endpoints: request bodies and binary replies. Plain values returned by a handler are sent
// as JSON; binary() marks raw bytes.
import { tooLarge, badRequest } from '../src/domain/errors.js';

export const MAX_UPLOAD = 80 << 20;
const MAX_JSON = 2 << 20;

export async function readBody(req, limit = MAX_UPLOAD) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw tooLarge('upload too large'); chunks.push(c); }
  return Buffer.concat(chunks);
}

export async function readJson(req) {
  const text = (await readBody(req, MAX_JSON)).toString('utf8');
  try { return JSON.parse(text || '{}'); } catch { throw badRequest('invalid JSON'); }
}

const BINARY = Symbol('binary');
/** Raw response body with its content type (and extra headers, e.g. caching). */
export const binary = (data, type, headers = {}) => ({ [BINARY]: true, data, type, headers });
/** {data, type} from a service, optionally cacheable for `maxAge` seconds. */
/** Content-Disposition for a download named `name` (ASCII fallback + UTF-8 name for accents and other scripts). */
export const attachment = (name) => ({ 'Content-Disposition':
  `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}` });
export const file = ({ data, type }, maxAge) => binary(data, type, maxAge ? { 'Cache-Control': `max-age=${maxAge}` } : {});

export function send(res, status, body) {
  if (body && body[BINARY]) {
    res.writeHead(status, { 'Content-Type': body.type, 'Cache-Control': 'no-store', ...body.headers });
    return res.end(body.data);
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
