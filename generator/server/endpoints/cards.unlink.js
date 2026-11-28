import { readJson } from '../http.js';
// The editor's card without its original card image (nothing is saved): {card} → {card, notes}.
export default { method: 'POST', path: '/api/cards/unlink',
  handler: async ({ req, services }) => services.render.unlinkSource((await readJson(req)).card || {}) };
