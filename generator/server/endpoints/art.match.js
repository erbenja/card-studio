import { readJson } from '../http.js';
// Library art ranked by similarity to an uploaded card image (fast, no exact placement).
export default { method: 'POST', path: '/api/art/match',
  handler: async ({ req, services }) => { const { sourceId, template, name } = await readJson(req); return services.pairing.rank(sourceId, template, name); } };
