import { binary } from '../http.js';
// One ready-made set symbol SVG.
// Uploaded SVGs may contain scripts: served with a policy that blocks them if one is opened directly.
export default { method: 'GET', path: '/api/set-symbols/:set/:name', handler: async ({ params, services }) => {
  const f = await services.symbols.file(params.set, params.name);
  return binary(f.data, f.type, { 'Cache-Control': 'no-cache', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" });
} };
