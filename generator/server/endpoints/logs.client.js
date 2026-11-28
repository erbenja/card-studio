import { readJson } from '../http.js';
// An error from the web UI (page error, failed request), written to the Studio log.
export default { method: 'POST', path: '/api/logs/client', handler: async ({ req, services }) => services.logs.client(await readJson(req)) };
