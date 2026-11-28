import { readJson } from '../http.js';
// Bulk edit: change template, set symbol or collector fields of one card.
export default { method: 'POST', path: '/api/cards/:id/patch',
  handler: async ({ params, req, services }) => services.cards.patch(params.id, await readJson(req)) };
