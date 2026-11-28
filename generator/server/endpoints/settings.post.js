import { readJson } from '../http.js';
// Change Studio preferences: the keys given replace the stored ones (null removes one). → all settings
export default { method: 'POST', path: '/api/settings', handler: async ({ req, services }) => services.settings.update(await readJson(req)) };
