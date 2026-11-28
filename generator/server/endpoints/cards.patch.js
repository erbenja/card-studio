import { readJson } from '../http.js';
// Change text, template, set symbol or collector fields of one card (bulk edit, Cards table); re-renders it.
export default { method: 'POST', path: '/api/cards/:id/patch',
  handler: async ({ params, req, services }) => services.cards.patch(params.id, await readJson(req)) };
